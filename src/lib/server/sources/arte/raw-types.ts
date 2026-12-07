/** The parts of ARTE's answers that are read. Everything may be missing. */

export interface RawEpisodeInfo {
	season?: number | null;
	episode?: number | null;
}

export interface RawParent {
	programId?: string;
	/** "TV_SERIES", "MAGAZINE" or "TOPIC" */
	kind?: string;
	/** "SERIES", "SEASON", "MINI_SERIES", "MAGAZINE" or "TOPIC" */
	catalogType?: string;
	title?: string;
}

/** An entry of any list. The pages of single titles carry a few more fields. */
export interface RawTeaser {
	programId?: string;
	kind?: { code?: string };
	title?: string;
	subtitle?: string | null;
	shortDescription?: string | null;
	fullDescription?: string | null;
	mainImage?: { url?: string | null } | null;
	url?: string;
	duration?: number | null;
	availability?: {
		start?: string | null;
		end?: string | null;
		hasVideoStreams?: boolean;
	} | null;
	firstBroadcastDate?: string | null;
	genre?: { label?: string } | null;
	ageRating?: number | null;
	audioVersions?: { code?: string }[] | null;
	episodeInfo?: RawEpisodeInfo | null;
	credits?: { code?: string; values?: string[] }[] | null;
	parentCollections?: RawParent[] | null;
}

export interface RawContent {
	data?: RawTeaser[];
	pagination?: {
		pages?: number;
		totalCount?: number;
		links?: { next?: string | null };
	} | null;
}

export interface RawZone {
	code?: string;
	title?: string;
	content?: RawContent;
}

export interface RawPage {
	metadata?: { description?: string };
	zones?: RawZone[];
}

export interface RawPlayerConfig {
	data?: {
		attributes?: {
			metadata?: { duration?: { seconds?: number } | null };
			restriction?: { geoblocking?: { restrictedArea?: boolean } | null } | null;
			streams?: { url?: string; protocol?: string }[];
			/** Why there is no stream, in German */
			error?: { code?: string; message?: string } | null;
		};
	};
}
