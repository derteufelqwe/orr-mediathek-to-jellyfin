import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach } from 'vitest';
import type { NewJob } from '../src/lib/server/download/queue.ts';
import type { MediaItem } from '../src/lib/shared/types.ts';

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

export const newJob = (id: string, overrides: Partial<NewJob> = {}): NewJob => ({
	item: item({ id, title: id }),
	batchId: null,
	target: `Filme/${id}/${id}.mp4`,
	options: { quality: 'best', audio: 'main', subtitles: false, writeNfo: false },
	metadata: { title: id, year: 2026, genre: '', plot: '' },
	series: null,
	overwrite: false,
	...overrides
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
