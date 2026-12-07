import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** A JSON file that is replaced atomically, so a crash never leaves half a file. */
export class JsonStore<T> {
	readonly #file: string;
	#writes: Promise<void> = Promise.resolve();

	constructor(file: string) {
		this.#file = file;
	}

	/** Returns null if there is no file yet. A damaged file is moved aside. */
	async load(): Promise<T | null> {
		let text: string;
		try {
			text = await readFile(this.#file, 'utf8');
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
			throw error;
		}
		try {
			return JSON.parse(text) as T;
		} catch {
			const backup = `${this.#file}.broken`;
			console.error(`Cannot read ${this.#file}, moving it to ${backup}`);
			await rename(this.#file, backup);
			return null;
		}
	}

	save(value: T): Promise<void> {
		const text = JSON.stringify(value, null, '\t');
		this.#writes = this.#writes
			.then(async () => {
				await mkdir(path.dirname(this.#file), { recursive: true });
				const temporary = `${this.#file}.tmp`;
				await writeFile(temporary, text, 'utf8');
				await rename(temporary, this.#file);
			})
			.catch((error) => console.error(`Cannot write ${this.#file}:`, error));
		return this.#writes;
	}
}
