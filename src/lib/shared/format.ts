const DAY_MS = 24 * 60 * 60 * 1000;

const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat('de-DE', {
	day: '2-digit',
	month: '2-digit',
	year: 'numeric'
});

export function formatBytes(bytes: number): string {
	if (bytes >= 1e12) return `${number.format(bytes / 1e12)} TB`;
	if (bytes >= 1e9) return `${number.format(bytes / 1e9)} GB`;
	return `${Math.round(bytes / 1e6)} MB`;
}

export const approxBytes = (bytes: number): string => `ca. ${formatBytes(bytes)}`;

/** Whole percent of a fraction, never more than is done */
export const percent = (fraction: number): number => Math.floor(fraction * 100);

export const formatSpeed = (bytesPerSecond: number): string =>
	`${number.format(bytesPerSecond / 1e6)} MB/s`;

export function formatDate(iso: string | null): string {
	if (!iso) return '';
	const value = new Date(iso);
	return Number.isNaN(value.getTime()) ? '' : date.format(value);
}

export function formatDuration(seconds: number | null): string {
	if (seconds === null) return '';
	return seconds < 60 ? `${Math.round(seconds)} Sek.` : `${Math.round(seconds / 60)} Min.`;
}

/** "noch 3 Min. 20 Sek.", never "noch 0 Sek." */
export function formatTimeLeft(seconds: number): string {
	const total = Math.max(1, Math.ceil(seconds));
	if (total < 60) return `noch ${total} Sek.`;
	if (total < 3600) return `noch ${Math.floor(total / 60)} Min. ${total % 60} Sek.`;
	const minutes = Math.ceil(total / 60);
	return `noch ${Math.floor(minutes / 60)} Std. ${minutes % 60} Min.`;
}

export function daysLeft(iso: string | null): number | null {
	if (!iso) return null;
	const until = new Date(iso).getTime();
	return Number.isNaN(until) ? null : Math.max(0, Math.ceil((until - Date.now()) / DAY_MS));
}

export const count = (n: number, one: string, many: string): string =>
	`${n} ${n === 1 ? one : many}`;
