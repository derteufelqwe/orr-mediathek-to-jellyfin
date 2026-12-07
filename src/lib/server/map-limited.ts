/** Like `Promise.all` over `values`, but with only a few tasks running at a time. */
export async function mapLimited<T, R>(
	values: T[],
	task: (value: T) => Promise<R>,
	concurrency = 8
): Promise<R[]> {
	const results = new Array<R>(values.length);
	let next = 0;
	const worker = async () => {
		while (next < values.length) {
			const index = next++;
			results[index] = await task(values[index] as T);
		}
	};
	await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, worker));
	return results;
}
