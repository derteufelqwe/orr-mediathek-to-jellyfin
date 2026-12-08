import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach } from 'vitest';
import type { JobReport } from '../src/lib/server/download/runner.ts';
import { Semaphore } from '../src/lib/server/pipeline/semaphore.ts';
import { UploadReceiver } from '../src/lib/server/pipeline/uploads.ts';
import type { DownloadOptions, Job, JobSpec, MediaItem } from '../src/lib/shared/types.ts';

export const item = (overrides: Partial<MediaItem> = {}): MediaItem => ({
	id: 'zdf:folge-100',
	source: 'zdf',
	pageUrl: null,
	type: 'episode',
	title: 'Herzschmerzen',
	description: 'Beschreibung',
	imageUrl: null,
	posterUrl: null,
	channel: 'ZDF',
	seriesId: 'zdf:serie-100',
	seriesTitle: 'Der Bergdoktor',
	season: 2,
	episode: 3,
	durationSeconds: 5400,
	airedAt: '2026-01-15T20:15:00.000+01:00',
	availableUntil: null,
	genre: 'Drama',
	fsk: 6,
	year: 2026,
	hasAudioDescription: true,
	hasSubtitles: true,
	...overrides
});

/** A Mediathek download; `options` belong to its source. */
export const newJob = (
	id: string,
	{ options, ...overrides }: Partial<JobSpec> & { options?: DownloadOptions } = {}
): JobSpec => ({
	source: {
		kind: 'mediathek',
		item: item({ id, title: id }),
		options: options ?? { quality: 'best', audio: 'main', subtitles: false, writeNfo: false }
	},
	batchId: null,
	target: `Filme/${id}/${id}.mp4`,
	metadata: { title: id, year: 2026, genre: '', plot: '' },
	series: null,
	overwrite: false,
	...overrides
});

export const activeJob = (spec: JobSpec, overrides: Partial<Job> = {}): Job => ({
	...spec,
	id: '1',
	state: 'active',
	stage: spec.source.kind === 'upload' ? 'upload' : 'download',
	waiting: false,
	progress: 0,
	downloadedBytes: 0,
	totalBytes: null,
	bytesPerSecond: 0,
	resolvedQuality: null,
	resumable: false,
	videoCodec: null,
	transcoded: null,
	captionsUrl: null,
	error: null,
	warning: null,
	...overrides
});

/** Applies what a runner reports, as the pipeline does. */
export const reportInto =
	(job: Job): JobReport =>
	(update) =>
		void Object.assign(job, update);

/** What a runner needs besides the sources. Staged videos count as H.264. */
export const processing = (root: string) => ({
	libraryDir: path.join(root, 'library'),
	stagingDir: path.join(root, 'staging'),
	ffprobePath: 'unused',
	transcoder: new Semaphore(1),
	uploads: new UploadReceiver(),
	probe: async () => ({ codec: 'h264', stream: 0, durationSeconds: 60 })
});

/** A fresh directory that is removed after the test. */
export function temporaryDirectories(): () => Promise<string> {
	const created: string[] = [];
	afterEach(async () => {
		await Promise.all(
			created.splice(0).map((directory) =>
				// Windows keeps a file locked for a moment after it was closed
				rm(directory, { recursive: true, force: true, maxRetries: 5 })
			)
		);
	});
	return async () => {
		const directory = await mkdtemp(path.join(tmpdir(), 'mediathek-test-'));
		created.push(directory);
		return directory;
	};
}
