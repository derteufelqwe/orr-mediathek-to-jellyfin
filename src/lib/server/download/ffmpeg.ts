/**
 * ffmpeg copies one HLS rendition into an MP4 without re-encoding, normally from the
 * segments downloaded before. Video and audio can come from separate playlists, which is
 * how the audio description is selected.
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { AppError } from '../errors.ts';
import type { TransferProgress } from './ranged.ts';

export interface RemuxOptions {
	ffmpegPath: string;
	/** Playlists: addresses, or file names relative to `cwd` */
	video: string;
	audio?: string;
	source: 'local' | 'network';
	cwd?: string;
	output: string;
	durationSeconds: number | null;
	signal: AbortSignal;
	onProgress: (progress: TransferProgress) => void;
}

const STALL_TIMEOUT_MS = 3 * 60 * 1000;

/** Playlists carry remote content, so each kind may only open what it is made of. */
const INPUT_RULES: Record<RemuxOptions['source'], string[]> = {
	local: ['-protocol_whitelist', 'file', '-allowed_extensions', 'ts'],
	network: ['-protocol_whitelist', 'http,https,tcp,tls,crypto']
};

export function ffmpegArguments(
	options: Pick<RemuxOptions, 'video' | 'audio' | 'source' | 'output'>
): string[] {
	const input = (playlist: string) => [...INPUT_RULES[options.source], '-i', playlist];
	return [
		'-hide_banner',
		'-loglevel',
		'error',
		'-nostdin',
		'-y',
		...input(options.video),
		...(options.audio ? input(options.audio) : []),
		'-map',
		'0:v:0',
		'-map',
		options.audio ? '1:a:0' : '0:a:0?',
		'-c',
		'copy',
		// Not every playlist carries a language tag, and the tracks offered here are German
		'-metadata:s:a:0',
		'language=deu',
		'-movflags',
		'+faststart',
		'-f',
		'mp4',
		'-progress',
		'pipe:1',
		'-nostats',
		options.output
	];
}

export function remuxHls(options: RemuxOptions): Promise<void> {
	options.signal.throwIfAborted();
	const child = spawn(options.ffmpegPath, ffmpegArguments(options), {
		cwd: options.cwd,
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true
	});

	let errorOutput = '';
	child.stderr.on('data', (data) => (errorOutput = (errorOutput + data).slice(-2000)));

	let stalled = false;
	const kill = () => child.kill('SIGKILL');
	const onStall = () => {
		stalled = true;
		kill();
	};
	let timer = setTimeout(onStall, STALL_TIMEOUT_MS);
	options.signal.addEventListener('abort', kill, { once: true });

	// `-progress` prints blocks of key=value lines, each ending with a "progress" line
	const values = new Map<string, string>();
	createInterface({ input: child.stdout }).on('line', (line) => {
		const [key = '', value = ''] = line.split('=', 2);
		values.set(key, value);
		if (key !== 'progress') return;
		clearTimeout(timer);
		timer = setTimeout(onStall, STALL_TIMEOUT_MS);
		const seconds = Number(values.get('out_time_us')) / 1e6 || 0;
		options.onProgress({
			downloadedBytes: Number(values.get('total_size')) || 0,
			totalBytes: null,
			fraction: options.durationSeconds ? Math.min(0.99, seconds / options.durationSeconds) : 0,
			resumable: false
		});
	});

	return new Promise((resolve, reject) => {
		let startError: Error | null = null;
		child.on('error', (error) => (startError = error));
		// "close" fires after the process released the output file
		child.on('close', (code) => {
			clearTimeout(timer);
			options.signal.removeEventListener('abort', kill);
			if (options.signal.aborted) reject(options.signal.reason);
			else if (startError) {
				reject(new AppError(`ffmpeg konnte nicht gestartet werden (${options.ffmpegPath}).`, 500));
			} else if (stalled) reject(new AppError('ffmpeg hat keine Daten mehr empfangen.', 502));
			else if (code !== 0) {
				const detail = errorOutput.trim().split('\n').at(-1) ?? `Code ${code}`;
				reject(new AppError(`ffmpeg ist fehlgeschlagen: ${detail}`, 502));
			} else resolve();
		});
	});
}
