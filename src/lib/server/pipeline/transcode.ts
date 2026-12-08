/**
 * How a staged video gets into the library: H.264 and H.265 are copied as they are,
 * everything else is converted to H.265 by the software encoder x265.
 */
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { failureDetail, runFfmpeg } from '../download/ffmpeg.ts';
import type { TransferProgress } from '../download/transfer.ts';
import { AppError, errorMessage } from '../errors.ts';

export interface VideoInfo {
	codec: string;
	/** Index of the video stream; cover pictures are streams of their own */
	stream: number;
	durationSeconds: number | null;
}

const KEPT_CODECS = new Set(['h264', 'hevc']);
const PROBE_TIMEOUT_MS = 60_000;
/** Playlists can point anywhere, so they are not accepted as videos */
const PLAYLIST_FORMATS = /\b(hls|concat|dash)\b/;
/** Containers that stay MP4 when transcoded; all others become Matroska */
const MP4_EXTENSIONS = new Set(['.mp4', '.m4v', '.mov']);

export const needsTranscode = (codec: string): boolean => !KEPT_CODECS.has(codec);

export const transcodedExtension = (file: string): '.mp4' | '.mkv' =>
	MP4_EXTENSIONS.has(path.extname(file).toLowerCase()) ? '.mp4' : '.mkv';

export interface ProbeOutput {
	streams?: {
		index: number;
		codec_type?: string;
		codec_name?: string;
		disposition?: { attached_pic?: number };
	}[];
	format?: { format_name?: string; duration?: string };
}

export function readProbe(output: ProbeOutput): VideoInfo {
	const video = output.streams?.find(
		(stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic
	);
	if (!video?.codec_name || PLAYLIST_FORMATS.test(output.format?.format_name ?? '')) {
		throw new AppError('Die Datei ist kein Video, das verarbeitet werden kann.');
	}
	return {
		codec: video.codec_name,
		stream: video.index,
		durationSeconds: Number(output.format?.duration) || null
	};
}

export async function probe(
	ffprobePath: string,
	file: string,
	signal: AbortSignal
): Promise<VideoInfo> {
	const entries = [
		'stream=index,codec_type,codec_name',
		'stream_disposition=attached_pic',
		'format=format_name,duration'
	].join(':');
	const args = ['-v', 'error', '-protocol_whitelist', 'file', '-show_entries', entries];
	let stdout: string;
	try {
		({ stdout } = await promisify(execFile)(ffprobePath, [...args, '-of', 'json', file], {
			signal,
			timeout: PROBE_TIMEOUT_MS,
			windowsHide: true
		}));
	} catch (error) {
		signal.throwIfAborted();
		const { code, stderr } = error as { code?: unknown; stderr?: string };
		if (code === 'ENOENT') {
			throw new AppError(`ffprobe konnte nicht gestartet werden (${ffprobePath}).`, 500);
		}
		const detail = stderr ? failureDetail(stderr, null) : errorMessage(error);
		throw new AppError(`Die Datei kann nicht gelesen werden: ${detail}`);
	}
	return readProbe(JSON.parse(stdout) as ProbeOutput);
}

/** `target` is the final name, which says what container to write. */
export function transcodeArguments(
	input: string,
	output: string,
	stream: number,
	target: string
): string[] {
	const mp4 = path.extname(target).toLowerCase() === '.mp4';
	return [
		'-hide_banner',
		'-loglevel',
		'error',
		'-nostdin',
		'-y',
		'-protocol_whitelist',
		'file',
		'-i',
		input,
		'-map',
		`0:${stream}`,
		'-map',
		'0:a?',
		'-map',
		'0:s?',
		// Fonts that subtitles bring along
		...(mp4 ? [] : ['-map', '0:t?']),
		'-c',
		'copy',
		'-c:v',
		'libx265',
		'-preset',
		'medium',
		'-crf',
		'20',
		'-x265-params',
		'log-level=error',
		// Apple devices only play H.265 with this tag
		...(mp4 ? ['-tag:v', 'hvc1', '-movflags', '+faststart', '-f', 'mp4'] : ['-f', 'matroska']),
		'-progress',
		'pipe:1',
		'-nostats',
		output
	];
}

export interface TranscodeOptions {
	ffmpegPath: string;
	input: string;
	output: string;
	target: string;
	info: VideoInfo;
	signal: AbortSignal;
	onProgress: (progress: TransferProgress) => void;
}

export function transcode(options: TranscodeOptions): Promise<void> {
	const { info, input, output, target, onProgress } = options;
	return runFfmpeg({
		ffmpegPath: options.ffmpegPath,
		args: transcodeArguments(input, output, info.stream, target),
		signal: options.signal,
		stallMessage: 'ffmpeg macht keine Fortschritte mehr.',
		onProgress: ({ seconds, bytes }) =>
			onProgress({
				downloadedBytes: bytes,
				totalBytes: null,
				fraction: info.durationSeconds ? Math.min(0.99, seconds / info.durationSeconds) : 0,
				resumable: false
			})
	});
}

export async function copyWithProgress(
	input: string,
	output: string,
	signal: AbortSignal,
	onProgress: (progress: TransferProgress) => void
): Promise<void> {
	const { size } = await stat(input);
	let copied = 0;
	await pipeline(
		createReadStream(input, { highWaterMark: 1024 * 1024 }),
		async function* (chunks: AsyncIterable<Buffer>) {
			for await (const chunk of chunks) {
				copied += chunk.length;
				onProgress({
					downloadedBytes: copied,
					totalBytes: size,
					fraction: size ? copied / size : 0,
					resumable: false
				});
				yield chunk;
			}
		},
		createWriteStream(output),
		{ signal }
	);
}
