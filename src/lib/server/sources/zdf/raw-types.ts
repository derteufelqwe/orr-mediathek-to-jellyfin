/** The parts of ZDF's JSON documents this app reads. Every field is optional on purpose. */

export const TARGET = 'http://zdf.de/rels/target';
export const SHARING_URL = 'http://zdf.de/rels/sharing-url';
export const BRAND = 'http://zdf.de/rels/brand';
export const SEASON = 'http://zdf.de/rels/cmdm/season';
export const RESULTS = 'http://zdf.de/rels/search/results';
export const PTMD_TEMPLATE = 'http://zdf.de/rels/streams/ptmd-template';
export const MOVED_PERMANENTLY = 'http://zdf.de/rels/moved-permanently';

export interface RawProgramme {
	episodeNumber?: number | string | null;
	genre?: string | null;
	fsk?: number | string | null;
	year?: number | string | null;
	[SEASON]?: { seasonNumber?: number | string | null };
}

export interface RawVideo {
	duration?: number;
	attrs?: string[];
	fsk?: string;
	visibleTo?: string;
	extId?: string;
	[PTMD_TEMPLATE]?: string;
	streams?: { default?: { extId?: string; [PTMD_TEMPLATE]?: string } };
}

export interface RawDocument {
	id?: string;
	contentType?: string;
	profile?: string;
	location?: string;
	title?: string;
	teaserHeadline?: string;
	teasertext?: string;
	leadParagraph?: string;
	editorialDate?: string;
	endDate?: string;
	tvService?: string;
	teaserImageRef?: { layouts?: Record<string, string> };
	[SHARING_URL]?: string;
	[BRAND]?: { [TARGET]?: { id?: string; title?: string; teaserHeadline?: string } };
	programmeItem?: { [TARGET]?: RawProgramme }[];
	episodeInfo?: { seasonNumber?: number | null; episodeNumber?: number | null };
	mainVideoContent?: { [TARGET]?: RawVideo };
	module?: RawModule[];
}

export interface RawTeaser {
	[TARGET]?: RawDocument;
}

export interface RawResultList {
	totalResultsCount?: number;
	next?: string;
	[RESULTS]?: RawTeaser[];
}

export interface RawModule {
	title?: string;
	teaser?: RawTeaser[];
	filterRef?: { results?: RawResultList; resultsWithVideo?: RawResultList };
}

export interface RawTrack {
	class?: string;
	uri?: string;
}

export interface RawPtmd {
	attributes?: { duration?: { value?: number } };
	captions?: { format?: string; language?: string; uri?: string }[];
	priorityList?: {
		formitaeten?: {
			mimeType?: string;
			isAdaptive?: boolean;
			qualities?: { quality?: string; audio?: { tracks?: RawTrack[] } }[];
		}[];
	}[];
}
