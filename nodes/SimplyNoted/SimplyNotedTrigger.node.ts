import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import {
	getMailingTracking,
	simplyNotedApiRequest,
	simplyNotedApiRequestAllItems,
} from './GenericFunctions';

const MAX_REMEMBERED = 5000;

interface TriggerState extends IDataObject {
	event?: string;
	scope?: string;
	initialized?: boolean;
	seenIds?: string[];
	statuses?: Record<string, string>;
	tracking?: Record<string, Record<string, string>>;
	scans?: Record<string, string[]>;
}

const CREATED_EVENTS: Record<string, { endpoint: string; key: string }> = {
	cardCreated: { endpoint: '/cards', key: 'cards' },
	listCreated: { endpoint: '/lists', key: 'lists' },
	mailingCreated: { endpoint: '/mailings', key: 'mailings' },
	senderProfileCreated: { endpoint: '/sender_profiles', key: 'sender_profiles' },
};

const norm = (value: unknown) =>
	String(value ?? '')
		.trim()
		.toLowerCase()
		.replace(/\s+/g, '_');

function byNewest(a: IDataObject, b: IDataObject): number {
	return String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));
}

/** recent_scans has no documented response shape, so look for the scan array wherever it is. */
function findScans(response: unknown): IDataObject[] {
	if (Array.isArray(response)) return response as IDataObject[];
	if (!response || typeof response !== 'object') return [];
	const data = response as IDataObject;
	const candidates = [data, data.mailing as IDataObject | undefined].filter(
		Boolean,
	) as IDataObject[];
	for (const source of candidates) {
		for (const key of ['recent_scans', 'scans', 'qr_scans']) {
			if (Array.isArray(source[key])) return source[key] as IDataObject[];
		}
	}
	for (const source of candidates) {
		for (const [key, value] of Object.entries(source)) {
			if (key.toLowerCase().includes('scan') && Array.isArray(value)) return value as IDataObject[];
		}
	}
	return [];
}

function scanKey(scan: IDataObject): string {
	if (scan && typeof scan === 'object' && scan.id !== undefined) return String(scan.id);
	return JSON.stringify(scan);
}

export class SimplyNotedTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Simply Noted Trigger',
		name: 'simplyNotedTrigger',
		icon: { light: 'file:simplynoted.png', dark: 'file:simplynoted.png' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["event"]}}',
		description:
			'Starts a workflow when cards are delivered, QR codes are scanned, or mailings change in Simply Noted',
		defaults: { name: 'Simply Noted Trigger' },
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'simplyNotedApi', required: true }],
		properties: [
			{
				displayName: 'Trigger On',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				default: 'trackingUpdated',
				options: [
					{
						name: 'Card Delivery Status Changed',
						value: 'trackingUpdated',
						description:
							'A recipient’s card moves to sent, in transit, delivered or failed. One item per recipient.',
					},
					{
						name: 'Mailing Status Changed',
						value: 'mailingStatusChanged',
						description: 'A mailing moves to submitted, production, mailed, failed or cancelled',
					},
					{
						name: 'New Card Design',
						value: 'cardCreated',
						description: 'A card design is added to the account',
					},
					{
						name: 'New List',
						value: 'listCreated',
						description: 'A recipient list is added to the account',
					},
					{
						name: 'New Mailing',
						value: 'mailingCreated',
						description: 'A mailing or single handwritten card is created, from any source',
					},
					{
						name: 'New Sender Profile',
						value: 'senderProfileCreated',
						description: 'A sender profile is added to the account',
					},
					{
						name: 'QR Code Scanned',
						value: 'qrScanned',
						description: 'A recipient scans the QR code on their card',
					},
				],
			},
			{
				displayName: 'Only for Statuses',
				name: 'mailingStatuses',
				type: 'multiOptions',
				default: [],
				description: 'Leave empty to trigger on every status change',
				displayOptions: { show: { event: ['mailingStatusChanged'] } },
				options: [
					{ name: 'Cancelled', value: 'cancelled' },
					{ name: 'Failed', value: 'failed' },
					{ name: 'Mailed', value: 'mailed' },
					{ name: 'Production', value: 'production' },
					{ name: 'Submitted', value: 'submitted' },
					{ name: 'Uploading', value: 'uploading' },
				],
			},
			{
				displayName: 'Only for Statuses',
				name: 'trackingStatuses',
				type: 'multiOptions',
				default: ['delivered'],
				description: 'Leave empty to trigger on every delivery status change',
				displayOptions: { show: { event: ['trackingUpdated'] } },
				options: [
					{ name: 'Delivered', value: 'delivered' },
					{ name: 'Failed', value: 'fail' },
					{ name: 'In Transit', value: 'in_transit' },
					{ name: 'Sent', value: 'sent' },
				],
			},
			{
				displayName: 'Mailings to Watch',
				name: 'mailingScope',
				type: 'options',
				default: 'recent',
				displayOptions: { show: { event: ['trackingUpdated', 'qrScanned'] } },
				options: [
					{
						name: 'All Recent Mailings',
						value: 'recent',
						description: 'Automatically watch mailings created in the last few weeks',
					},
					{
						name: 'Specific Mailings',
						value: 'specific',
						description: 'Watch only the mailing IDs you list',
					},
				],
			},
			{
				displayName: 'Mailing IDs',
				name: 'mailingIds',
				type: 'string',
				default: '',
				required: true,
				placeholder:
					'e.g. 6f809720-af8e-4e1c-ae19-410deea02676, 4068bb1c-eaca-464a-9e2b-0f394e1527bd',
				description: 'Comma-separated list of mailing IDs to watch',
				displayOptions: {
					show: { event: ['trackingUpdated', 'qrScanned'], mailingScope: ['specific'] },
				},
			},
			{
				displayName: 'Watch Mailings Created in the Last (Days)',
				name: 'lookbackDays',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 45,
				description: 'Older mailings stop being checked',
				displayOptions: {
					show: { event: ['trackingUpdated', 'qrScanned'], mailingScope: ['recent'] },
				},
			},
			{
				displayName: 'Max Mailings to Check per Poll',
				name: 'maxMailings',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 200 },
				default: 25,
				description:
					'Each watched mailing costs at least one API request per poll. The newest mailings are checked first.',
				displayOptions: {
					show: { event: ['trackingUpdated', 'qrScanned'], mailingScope: ['recent'] },
				},
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Act on Behalf of User ID',
						name: 'actorId',
						type: 'string',
						default: '',
						description:
							'Watch another user’s account (sent as the x-actor-ID header). That user must be in your account or have authorized you through a partner integration.',
					},
				],
			},
		],
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const event = this.getNodeParameter('event') as string;
		const { actorId } = this.getNodeParameter('options', {}) as { actorId?: string };
		const manual = this.getMode() === 'manual';
		const state = this.getWorkflowStaticData('node') as TriggerState;

		const scope =
			event === 'trackingUpdated' || event === 'qrScanned'
				? `${this.getNodeParameter('mailingScope', 'recent')}:${this.getNodeParameter('mailingIds', '')}`
				: '';

		// A changed configuration invalidates what we remembered.
		if (state.event !== event || state.scope !== scope || state.actorId !== (actorId ?? '')) {
			for (const key of Object.keys(state)) delete state[key];
			state.event = event;
			state.scope = scope;
			state.actorId = actorId ?? '';
		}
		const firstRun = !state.initialized;
		const output: IDataObject[] = [];

		const fetchAll = (endpoint: string, key: string) =>
			simplyNotedApiRequestAllItems.call(this, endpoint, [key], {}, actorId);

		const watchedMailings = async (): Promise<IDataObject[]> => {
			if (this.getNodeParameter('mailingScope', 'recent') === 'specific') {
				return String(this.getNodeParameter('mailingIds', ''))
					.split(',')
					.map((entry) => entry.trim())
					.filter(Boolean)
					.map((id) => ({ id }));
			}
			const lookbackDays = this.getNodeParameter('lookbackDays', 45) as number;
			const maxMailings = this.getNodeParameter('maxMailings', 25) as number;
			const cutoff = Date.now() - lookbackDays * 24 * 60 * 60 * 1000;
			return (await fetchAll('/mailings', 'mailings'))
				.filter((mailing) => {
					const created = Date.parse(String(mailing.created_at ?? ''));
					const status = norm(mailing.status);
					return (
						(Number.isNaN(created) || created >= cutoff) &&
						status !== 'cancelled' &&
						status !== 'failed'
					);
				})
				.sort(byNewest)
				.slice(0, maxMailings);
		};

		// ------------------------------------------------------------ new records
		if (CREATED_EVENTS[event]) {
			const { endpoint, key } = CREATED_EVENTS[event];
			const records = (await fetchAll(endpoint, key)).sort(byNewest);
			if (manual) {
				if (records.length) output.push(records[0]);
			} else {
				const seen = new Set(state.seenIds ?? []);
				for (const record of records) {
					const id = String(record.id);
					if (seen.has(id)) continue;
					seen.add(id);
					if (!firstRun) output.push(record);
				}
				state.seenIds = [...seen].slice(-MAX_REMEMBERED);
			}
		}

		// ------------------------------------------------------------ mailing status
		else if (event === 'mailingStatusChanged') {
			const wanted = this.getNodeParameter('mailingStatuses', []) as string[];
			const mailings = (await fetchAll('/mailings', 'mailings')).sort(byNewest);
			if (manual) {
				const sample = mailings.find((m) => !wanted.length || wanted.includes(norm(m.status)));
				if (sample) output.push({ ...sample, previous_status: null });
			} else {
				const statuses = state.statuses ?? {};
				for (const mailing of mailings) {
					const id = String(mailing.id);
					const current = norm(mailing.status);
					const previous = statuses[id];
					statuses[id] = current;
					if (firstRun || previous === current) continue;
					if (wanted.length && !wanted.includes(current)) continue;
					output.push({ ...mailing, previous_status: previous ?? null });
				}
				state.statuses = statuses;
			}
		}

		// ------------------------------------------------------------ per-recipient tracking
		else if (event === 'trackingUpdated') {
			const wanted = this.getNodeParameter('trackingStatuses', []) as string[];
			const tracking = state.tracking ?? {};
			const mailings = await watchedMailings();
			for (const mailing of mailings) {
				const mailingId = String(mailing.id);
				const { contacts } = await getMailingTracking.call(this, mailingId, actorId);
				const known = tracking[mailingId] ?? {};
				for (const contact of contacts) {
					const contactId = String(contact.id);
					const current = norm(contact.status);
					const previous = known[contactId];
					const matches = !wanted.length || wanted.includes(current);
					if (manual) {
						if (matches && !output.length) {
							output.push({
								...contact,
								previous_status: null,
								mailing_id: mailingId,
								mailing_name: mailing.name ?? null,
							});
						}
						continue;
					}
					known[contactId] = current;
					if (firstRun || previous === current || !matches) continue;
					output.push({
						...contact,
						previous_status: previous ?? null,
						mailing_id: mailingId,
						mailing_name: mailing.name ?? null,
					});
				}
				if (manual && output.length) break;
				tracking[mailingId] = known;
			}
			if (!manual) {
				const watched = new Set(mailings.map((m) => String(m.id)));
				for (const id of Object.keys(tracking)) if (!watched.has(id)) delete tracking[id];
				state.tracking = tracking;
			}
		}

		// ------------------------------------------------------------ QR scans
		else if (event === 'qrScanned') {
			const scans = state.scans ?? {};
			const mailings = await watchedMailings();
			for (const mailing of mailings) {
				const mailingId = String(mailing.id);
				const response = await simplyNotedApiRequest.call(
					this,
					'GET',
					`/mailings/${encodeURIComponent(mailingId)}/recent_scans`,
					{},
					{},
					actorId,
				);
				const found = findScans(response);
				const mailingName =
					mailing.name ?? ((response as IDataObject)?.mailing as IDataObject)?.name ?? null;
				if (manual) {
					if (found.length) {
						output.push({ ...found[0], mailing_id: mailingId, mailing_name: mailingName });
						break;
					}
					continue;
				}
				const seen = new Set(scans[mailingId] ?? []);
				for (const scan of found) {
					const key = scanKey(scan);
					if (seen.has(key)) continue;
					seen.add(key);
					if (!firstRun) output.push({ ...scan, mailing_id: mailingId, mailing_name: mailingName });
				}
				scans[mailingId] = [...seen].slice(-MAX_REMEMBERED);
			}
			if (!manual) {
				const watched = new Set(mailings.map((m) => String(m.id)));
				for (const id of Object.keys(scans)) if (!watched.has(id)) delete scans[id];
				state.scans = scans;
			}
		}

		if (!manual) state.initialized = true;
		if (!output.length) return null;
		return [this.helpers.returnJsonArray(output)];
	}
}
