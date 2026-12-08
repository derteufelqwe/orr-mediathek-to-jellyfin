import { getApp } from '#lib/server/app.ts';
import type { QueueSnapshot } from '#lib/shared/types.ts';
import type { RequestHandler } from './$types';

const HEARTBEAT_MS = 20_000;

/** Server-sent events: the whole pipeline after every change. */
export const GET: RequestHandler = async () => {
	const { pipeline } = await getApp();
	const encoder = new TextEncoder();
	let stop = () => {};

	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			const send = (chunk: string) => {
				try {
					controller.enqueue(encoder.encode(chunk));
				} catch {
					stop();
				}
			};
			const publish = (snapshot: QueueSnapshot) => send(`data: ${JSON.stringify(snapshot)}\n\n`);
			const unsubscribe = pipeline.subscribe(publish);
			const heartbeat = setInterval(() => send(': ping\n\n'), HEARTBEAT_MS);
			stop = () => {
				clearInterval(heartbeat);
				unsubscribe();
			};
			publish(pipeline.snapshot());
		},
		cancel: () => stop()
	});

	return new Response(stream, {
		headers: {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache',
			'X-Accel-Buffering': 'no'
		}
	});
};
