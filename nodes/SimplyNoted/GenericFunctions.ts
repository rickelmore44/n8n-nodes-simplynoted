import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodeListSearchResult,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

type SimplyNotedContext = IExecuteFunctions | ILoadOptionsFunctions | IPollFunctions;

const DEFAULT_BASE_URL = 'https://live.simplynoted.com/api/v2';
const MAX_PAGES = 200;

/**
 * Pull the human readable message out of a Simply Noted error body.
 * The API returns either { error: { code, message, details } } or { error: "text" }.
 */
function describeError(error: JsonObject): { message?: string; description?: string } {
	const sources = [
		(error.response as JsonObject | undefined)?.body,
		(error.response as JsonObject | undefined)?.data,
		((error.cause as JsonObject | undefined)?.response as JsonObject | undefined)?.data,
		(error.cause as JsonObject | undefined)?.response
			? ((error.cause as JsonObject).response as JsonObject).body
			: undefined,
		error.error,
		(error.context as JsonObject | undefined)?.data,
	];
	for (const source of sources) {
		let body = source as unknown;
		if (typeof body === 'string') {
			try {
				body = JSON.parse(body);
			} catch {
				continue;
			}
		}
		if (!body || typeof body !== 'object') continue;
		const err = (body as IDataObject).error;
		if (typeof err === 'string') return { message: err };
		if (err && typeof err === 'object') {
			const e = err as IDataObject;
			const fields = (e.details as IDataObject | undefined)?.fields;
			return {
				message: (e.message as string) ?? (e.code as string),
				description: fields
					? `${(e.code as string) ?? 'error'}: ${JSON.stringify(fields)}`
					: (e.code as string | undefined),
			};
		}
	}
	return {};
}

export async function simplyNotedApiRequest(
	this: SimplyNotedContext,
	method: IHttpRequestMethods,
	endpoint: string,
	body: IDataObject = {},
	qs: IDataObject = {},
	actorId?: string,
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
	const credentials = await this.getCredentials('simplyNotedApi');
	const baseUrl = ((credentials.baseUrl as string) || DEFAULT_BASE_URL).replace(/\/+$/, '');

	const options: IHttpRequestOptions = {
		method,
		url: `${baseUrl}${endpoint}`,
		headers: { Accept: 'application/json' },
		json: true,
	};
	if (Object.keys(qs).length) options.qs = qs;
	if (method !== 'GET' && Object.keys(body).length) options.body = body;
	if (actorId) options.headers!['x-actor-id'] = actorId;

	try {
		return await this.helpers.httpRequestWithAuthentication.call(this, 'simplyNotedApi', options);
	} catch (error) {
		const found = describeError(error as JsonObject);
		const message = found.message;
		const description =
			found.description ??
			(message && /isn.?t ready|please wait/i.test(message)
				? 'Simply Noted is still preparing this item. Wait a minute, then run the step again.'
				: undefined);

		// n8n already wraps failed requests in a NodeApiError with a generic status message,
		// and re-wrapping returns that same object. Put the API's own message on it instead.
		if (error instanceof NodeApiError && message) {
			error.message = message;
			error.description = description;
		}
		throw new NodeApiError(
			this.getNode(),
			error as JsonObject,
			message ? { message, description } : undefined,
		);
	}
}

/**
 * Responses are inconsistently wrapped ({ lists: [] }, { assets: { cards: [] } }, or a bare array).
 * Return the array for `key` wherever it lives.
 */
export function extractList(response: unknown, ...keys: string[]): IDataObject[] {
	if (Array.isArray(response)) return response as IDataObject[];
	if (!response || typeof response !== 'object') return [];
	const data = response as IDataObject;
	for (const key of keys) {
		if (Array.isArray(data[key])) return data[key] as IDataObject[];
		const assets = data.assets as IDataObject | undefined;
		if (assets && Array.isArray(assets[key])) return assets[key] as IDataObject[];
		const nestedData = data.data as IDataObject | undefined;
		if (Array.isArray(nestedData)) return nestedData as IDataObject[];
		if (nestedData && Array.isArray(nestedData[key])) return nestedData[key] as IDataObject[];
	}
	return [];
}

/** Return response[key] when the API wraps a single record, otherwise the response itself. */
export function unwrap(response: unknown, key: string): IDataObject {
	if (response && typeof response === 'object' && !Array.isArray(response)) {
		const data = response as IDataObject;
		const inner = data[key];
		if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
			// keep sibling fields such as token_balance next to the record
			const rest: IDataObject = { ...data };
			delete rest[key];
			return { ...(inner as IDataObject), ...rest };
		}
		return data;
	}
	return { result: response as IDataObject };
}

/**
 * Fetch every page of a collection. Endpoints that paginate return
 * { pagination: { page, limit, count, pages } }; the rest return everything at once.
 */
export async function simplyNotedApiRequestAllItems(
	this: SimplyNotedContext,
	endpoint: string,
	keys: string[],
	qs: IDataObject = {},
	actorId?: string,
	limit?: number,
): Promise<IDataObject[]> {
	const results: IDataObject[] = [];
	let page = 1;
	let previousFirstId: unknown;

	while (page <= MAX_PAGES) {
		const query: IDataObject = { ...qs };
		if (page > 1) query.page = page;
		const response = await simplyNotedApiRequest.call(this, 'GET', endpoint, {}, query, actorId);
		const items = extractList(response, ...keys);

		// guard against endpoints that ignore ?page and keep returning page 1
		const firstId = items[0]?.id;
		if (page > 1 && firstId !== undefined && firstId === previousFirstId) break;
		previousFirstId = firstId;

		results.push(...items);
		if (limit && results.length >= limit) return results.slice(0, limit);

		const pagination = (response as IDataObject)?.pagination as IDataObject | undefined;
		const pages = Number(pagination?.pages ?? 1);
		if (!pagination || !items.length || page >= pages) break;
		page++;
	}
	return results;
}

/** Tracking returns a summary next to the paginated contacts; keep both. */
export async function getMailingTracking(
	this: SimplyNotedContext,
	mailingId: string,
	actorId?: string,
): Promise<{ summary: IDataObject; contacts: IDataObject[] }> {
	const endpoint = `/mailings/${encodeURIComponent(mailingId)}/tracking`;
	const first = await simplyNotedApiRequest.call(this, 'GET', endpoint, {}, { page: 1 }, actorId);
	const contacts = extractList(first, 'contacts');
	const pages = Math.min(Number((first?.pagination as IDataObject)?.pages ?? 1), MAX_PAGES);
	for (let page = 2; page <= pages; page++) {
		const next = await simplyNotedApiRequest.call(this, 'GET', endpoint, {}, { page }, actorId);
		contacts.push(...extractList(next, 'contacts'));
	}
	return { summary: (first?.summary as IDataObject) ?? {}, contacts };
}

/** Message templates: use the index endpoint, falling back to the assets endpoint. */
export async function getAllMessages(
	this: SimplyNotedContext,
	actorId?: string,
): Promise<IDataObject[]> {
	try {
		const response = await simplyNotedApiRequest.call(this, 'GET', '/messages', {}, {}, actorId);
		const messages = extractList(response, 'messages');
		if (messages.length || Array.isArray((response as IDataObject)?.messages)) return messages;
	} catch {
		// fall through to assets
	}
	const assets = await simplyNotedApiRequest.call(this, 'GET', '/assets', {}, {}, actorId);
	return extractList(assets, 'messages');
}

function toSearchResult(
	items: IDataObject[],
	filter: string | undefined,
	label: (item: IDataObject) => string,
): INodeListSearchResult {
	const needle = (filter ?? '').toLowerCase();
	return {
		results: items
			.map((item) => ({ name: label(item) || String(item.id), value: String(item.id) }))
			.filter((entry) => !needle || entry.name.toLowerCase().includes(needle)),
	};
}

export async function searchCards(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const response = await simplyNotedApiRequest.call(this, 'GET', '/cards');
	return toSearchResult(extractList(response, 'cards'), filter, (c) =>
		[c.name, c.orientation].filter(Boolean).join(' · '),
	);
}

export async function searchSenderProfiles(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const response = await simplyNotedApiRequest.call(this, 'GET', '/sender_profiles');
	return toSearchResult(extractList(response, 'sender_profiles'), filter, (p) => {
		const name = (p.full_name as string) ?? [p.first_name, p.last_name].filter(Boolean).join(' ');
		const style = (p.handwriting as string) ?? '';
		return [name, style].filter(Boolean).join(' · ');
	});
}

export async function searchMessages(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const messages = await getAllMessages.call(this);
	return toSearchResult(messages, filter, (m) => {
		const preview = String(m.body ?? '')
			.replace(/\s+/g, ' ')
			.slice(0, 60);
		return (m.name as string) || preview;
	});
}

export async function searchLists(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const response = await simplyNotedApiRequest.call(this, 'GET', '/lists');
	return toSearchResult(extractList(response, 'lists'), filter, (l) =>
		l.size !== undefined ? `${l.name} (${l.size} contacts)` : String(l.name ?? ''),
	);
}

export async function searchMailings(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const response = await simplyNotedApiRequest.call(this, 'GET', '/mailings');
	return toSearchResult(extractList(response, 'mailings'), filter, (m) =>
		[m.name, m.status].filter(Boolean).join(' · '),
	);
}

export async function searchHandwritingStyles(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const response = await simplyNotedApiRequest.call(this, 'GET', '/handwriting_styles');
	return toSearchResult(extractList(response, 'handwriting_styles'), filter, (s) =>
		String(s.name ?? ''),
	);
}

/** Drop empty strings / undefined so optional fields are not sent as blanks. */
export function compact(data: IDataObject): IDataObject {
	const out: IDataObject = {};
	for (const [key, value] of Object.entries(data)) {
		if (value === undefined || value === null || value === '') continue;
		out[key] = value;
	}
	return out;
}
