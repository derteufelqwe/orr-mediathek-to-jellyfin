/** Converts the sites' WebVTT captions to SubRip, which every player understands. */

const TIMING = /^((?:\d+:)?\d{2}:\d{2}\.\d{3})\s+-->\s+((?:\d+:)?\d{2}:\d{2}\.\d{3})/;

const srtTime = (time: string) => {
	const parts = time.split(':');
	while (parts.length < 3) parts.unshift('00');
	const [hours = '00', ...rest] = parts;
	return [hours.padStart(2, '0'), ...rest].join(':').replace('.', ',');
};

/** Keeps the basic formatting SubRip knows and drops WebVTT's class and voice tags. */
const clean = (line: string) =>
	line
		.replace(/<(?!\/?[ibu]>)[^>]*>/g, '')
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&nbsp;', ' ')
		.replaceAll('&amp;', '&');

export function vttToSrt(vtt: string): string {
	const blocks = vtt.replace(/^\uFEFF/, '').split(/\r?\n(?:[ \t]*\r?\n)+/);
	const cues: string[] = [];

	for (const block of blocks) {
		const lines = block.split(/\r?\n/);
		const timingIndex = lines.findIndex((line) => TIMING.test(line));
		if (timingIndex < 0) continue;
		const timing = TIMING.exec(lines[timingIndex] as string) as RegExpExecArray;
		const text = lines
			.slice(timingIndex + 1)
			.map(clean)
			.filter((line) => line.trim());
		if (!text.length) continue;
		cues.push(
			`${cues.length + 1}\n${srtTime(timing[1] as string)} --> ${srtTime(timing[2] as string)}\n${text.join('\n')}\n`
		);
	}
	return cues.join('\n');
}
