/** The parts of the ARD API's answers this app reads. Everything can be missing. */

export interface RawImage {
	/** Contains "{width}" */
	src?: string;
}

export interface RawShow {
	/** A "crid://…" address in lists, already encoded on item pages */
	id?: string;
	/** Present in lists: the id the other endpoints expect */
	self?: { id?: string };
	title?: string;
	/** SINGLE, SEASON_SERIES or INFINITE_SERIES */
	coreAssetType?: string;
	availableSeasons?: string[] | null;
}

export interface RawPublication {
	name?: string;
	partner?: string;
}

export interface RawTeaser {
	id?: string;
	/** "ondemand", "show", "live", … */
	type?: string;
	/** EPISODE, SECTION, EXTRA_…; for shows the kind of show */
	coreAssetType?: string;
	shortTitle?: string;
	mediumTitle?: string;
	longTitle?: string;
	duration?: number;
	broadcastedOn?: string;
	availableTo?: string;
	/** "UT", "AD", "DGS" */
	binaryFeatures?: string[];
	maturityContentRating?: string;
	images?: { aspect16x9?: RawImage };
	publicationService?: RawPublication;
	show?: RawShow | null;
}

export interface RawTeaserList {
	teasers?: RawTeaser[];
	pagination?: { totalElements?: number };
}

export interface RawMedia {
	url?: string;
	mimeType?: string;
	maxVResolutionPx?: number;
	audios?: { kind?: string; languageCode?: string }[];
}

export interface RawMediaCollection {
	meta?: { durationSeconds?: number };
	streams?: { kind?: string; media?: RawMedia[] }[];
	subtitles?: {
		kind?: string;
		languageCode?: string;
		sources?: { kind?: string; url?: string }[];
	}[];
}

/** The first widget of an item page */
export interface RawPlayer {
	type?: string;
	title?: string;
	synopsis?: string;
	availableTo?: string;
	broadcastedOn?: string;
	binaryFeatures?: string[];
	maturityContentRating?: string;
	blockedByFsk?: boolean;
	image?: RawImage;
	publicationService?: RawPublication;
	show?: RawShow | null;
	mediaCollection?: { embedded?: RawMediaCollection };
}

export interface RawItemPage {
	coreAssetType?: string;
	widgets?: RawPlayer[];
}

/** The page of a show */
export interface RawGrouping {
	title?: string;
	synopsis?: string;
	coreAssetType?: string;
	binaryFeatures?: string[];
	images?: { aspect16x9?: RawImage };
	image?: RawImage;
	heroImage?: RawImage;
	publicationService?: RawPublication;
}
