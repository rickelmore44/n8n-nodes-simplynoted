import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	CARD_ORDER_OMITTED_KEYS,
	fieldProperties,
	operationProperties,
	resourceProperty,
} from './descriptions';
import {
	compact,
	extractList,
	getAllMessages,
	getMailingTracking,
	searchCards,
	searchHandwritingStyles,
	searchLists,
	searchMailings,
	searchMessages,
	searchSenderProfiles,
	simplyNotedApiRequest,
	simplyNotedApiRequestAllItems,
	unwrap,
} from './GenericFunctions';

const CONTACT_KEYS = [
	'first_name',
	'last_name',
	'street_1',
	'street_2',
	'city',
	'state',
	'zipcode',
	'email',
	'phone',
	'second_first_name',
	'second_last_name',
	'second_email',
	'second_phone',
	'custom_1',
	'custom_2',
	'custom_3',
	'custom_4',
];

const LABELS: Record<string, string> = {
	cardId: 'Card Design',
	senderProfileId: 'Sender Profile',
	messageId: 'Message Template',
	mailingId: 'Mailing',
	listId: 'List',
	handwritingStyleId: 'Handwriting Style',
	contactsJson: 'Recipients (JSON)',
	subUserBody: 'Request Body (JSON)',
};

const MAILING_FIELDS = [
	'id',
	'name',
	'status',
	'size',
	'target_date',
	'submitted_at',
	'sent_at',
	'created_at',
	'campaign_name',
	'token_balance',
	'card_id',
];

const CARD_FIELDS = [
	'id',
	'name',
	'orientation',
	'width',
	'height',
	'layout_type',
	'is_draft',
	'pdf_url',
	'created_at',
	'updated_at',
];

/** Simplified output: the most useful fields first, flattened, at most 10. */
function simplify(record: IDataObject, fields: string[]): IDataObject {
	const source: IDataObject = { ...record };
	const card = record.card as IDataObject | undefined;
	if (card && typeof card === 'object' && source.card_id === undefined) source.card_id = card.id;
	const out: IDataObject = {};
	for (const field of fields) {
		if (source[field] === undefined) continue;
		out[field] = source[field];
		if (Object.keys(out).length === 10) break;
	}
	return out;
}

function buildContact(ctx: IExecuteFunctions, i: number): IDataObject {
	const extra = ctx.getNodeParameter('contactAdditionalFields', i, {}) as IDataObject;
	return compact({
		first_name: ctx.getNodeParameter('firstName', i) as string,
		last_name: ctx.getNodeParameter('lastName', i, '') as string,
		street_1: ctx.getNodeParameter('street1', i) as string,
		city: ctx.getNodeParameter('city', i) as string,
		state: ctx.getNodeParameter('state', i) as string,
		zipcode: String(ctx.getNodeParameter('zipcode', i)),
		...extra,
	});
}

function parseJsonParameter(ctx: IExecuteFunctions, name: string, i: number): unknown {
	const raw = ctx.getNodeParameter(name, i);
	if (typeof raw !== 'string') return raw;
	try {
		return JSON.parse(raw);
	} catch (error) {
		throw new NodeOperationError(ctx.getNode(), `'${LABELS[name] ?? name}' is not valid JSON`, {
			itemIndex: i,
			description: `Check the JSON syntax and try again. Details: ${(error as Error).message}`,
		});
	}
}

/** Keep API and validation errors as they are; wrap anything unexpected. */
function asNodeError(ctx: IExecuteFunctions, error: unknown, itemIndex: number) {
	if (error instanceof NodeApiError || error instanceof NodeOperationError) return error;
	return new NodeOperationError(ctx.getNode(), error as Error, { itemIndex });
}

function locatorValue(ctx: IExecuteFunctions, name: string, i: number): string {
	const value = ctx.getNodeParameter(name, i, '', { extractValue: true });
	const id = String(value ?? '').trim();
	if (!id) {
		const label = LABELS[name] ?? name;
		throw new NodeOperationError(ctx.getNode(), `No value set for '${label}'`, {
			itemIndex: i,
			description: `Choose an entry from the list or enter an ID in the '${label}' parameter`,
		});
	}
	return id;
}

export class SimplyNoted implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Simply Noted',
		name: 'simplyNoted',
		icon: { light: 'file:simplynoted.png', dark: 'file:simplynoted.png' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Send real handwritten cards and manage mailings with Simply Noted',
		defaults: { name: 'Simply Noted' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'simplyNotedApi', required: true }],
		properties: [resourceProperty, ...operationProperties, ...fieldProperties],
	};

	methods = {
		listSearch: {
			searchCards,
			searchHandwritingStyles,
			searchLists,
			searchMailings,
			searchMessages,
			searchSenderProfiles,
		},
		loadOptions: {
			async getLists(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const response = await simplyNotedApiRequest.call(this, 'GET', '/lists');
				return extractList(response, 'lists').map((list) => ({
					name: list.size !== undefined ? `${list.name} (${list.size} contacts)` : `${list.name}`,
					value: String(list.id),
				}));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;

		const push = (data: IDataObject | IDataObject[], itemIndexes: number[]) => {
			returnData.push(
				...this.helpers.constructExecutionMetaData(this.helpers.returnJsonArray(data), {
					itemData: itemIndexes.map((item) => ({ item })),
				}),
			);
		};

		// List > Create from input items: every item is one recipient of a single new list.
		if (
			resource === 'list' &&
			operation === 'create' &&
			this.getNodeParameter('contactsSource', 0) === 'inputItems'
		) {
			const allIndexes = items.map((_, index) => index);
			try {
				const contacts = items.map((_, index) => buildContact(this, index));
				const { actorId } = this.getNodeParameter('options', 0, {}) as { actorId?: string };
				const response = await simplyNotedApiRequest.call(
					this,
					'POST',
					'/lists',
					{
						list: {
							name: this.getNodeParameter('name', 0) as string,
							size: contacts.length,
							contacts,
						},
					},
					{},
					actorId,
				);
				push(unwrap(response, 'list'), allIndexes);
			} catch (error) {
				if (!this.continueOnFail()) throw asNodeError(this, error, 0);
				push({ error: (error as Error).message }, allIndexes);
			}
			return [returnData];
		}

		for (let i = 0; i < items.length; i++) {
			try {
				const { actorId } = this.getNodeParameter('options', i, {}) as { actorId?: string };
				const request = (
					method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
					endpoint: string,
					body: IDataObject = {},
					qs: IDataObject = {},
				) => simplyNotedApiRequest.call(this, method, endpoint, body, qs, actorId);
				const getMany = async (endpoint: string, keys: string[]) => {
					const all = this.getNodeParameter('returnAll', i, false) as boolean;
					const limit = all ? undefined : (this.getNodeParameter('limit', i, 50) as number);
					return await simplyNotedApiRequestAllItems.call(this, endpoint, keys, {}, actorId, limit);
				};
				const id = (name: string) => encodeURIComponent(locatorValue(this, name, i));

				const simple = (record: IDataObject, fields: string[]) =>
					(this.getNodeParameter('simplify', i, true) as boolean)
						? simplify(record, fields)
						: record;

				let result: IDataObject | IDataObject[] = {};

				// ---------------------------------------------------------------- singleCard
				if (resource === 'singleCard' && operation === 'send') {
					const contact = buildContact(this, i);
					// Workflows saved before 0.1.4 can still have an email set here.
					for (const key of CARD_ORDER_OMITTED_KEYS) delete contact[key];
					const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
					const body: IDataObject = {
						card_id: locatorValue(this, 'cardId', i),
						sender_profile_id: locatorValue(this, 'senderProfileId', i),
						contact,
					};
					if (this.getNodeParameter('messageSource', i) === 'template') {
						body.message_id = locatorValue(this, 'messageId', i);
					} else {
						body.message_body = this.getNodeParameter('messageBody', i) as string;
					}
					const recipient = [contact.first_name, contact.last_name].filter(Boolean).join(' ');
					body.name =
						(additional.name as string) ||
						`n8n - ${recipient} - ${Date.now()}${items.length > 1 ? `-${i}` : ''}`;
					if (additional.qr_override_url) body.qr_override_url = additional.qr_override_url;

					result = await request('POST', '/single_card_mailings', { single_card_mailing: body });
				}

				// ---------------------------------------------------------------- mailing
				else if (resource === 'mailing') {
					if (operation === 'create') {
						const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
						const rawLists = this.getNodeParameter('listIds', i) as string[] | string;
						const listIds = (Array.isArray(rawLists) ? rawLists : String(rawLists).split(','))
							.map((entry) => String(entry).trim())
							.filter(Boolean);
						if (!listIds.length) {
							throw new NodeOperationError(
								this.getNode(),
								"No lists selected in 'List Names or IDs'",
								{
									itemIndex: i,
									description: "Select at least one list in the 'List Names or IDs' parameter",
								},
							);
						}
						const response = await request('POST', '/mailings', {
							mailing: compact({
								name: this.getNodeParameter('name', i) as string,
								sender_profile_id: locatorValue(this, 'senderProfileId', i),
								card_id: locatorValue(this, 'cardId', i),
								message_id: locatorValue(this, 'messageId', i),
								list_ids: listIds,
								...additional,
							}),
						});
						result = simple(unwrap(response, 'mailing'), MAILING_FIELDS);
					} else if (operation === 'get') {
						result = simple(
							unwrap(await request('GET', `/mailings/${id('mailingId')}`), 'mailing'),
							MAILING_FIELDS,
						);
					} else if (operation === 'getAll') {
						result = (await getMany('/mailings', ['mailings'])).map((mailing) =>
							simple(mailing, MAILING_FIELDS),
						);
					} else if (operation === 'cancel') {
						const mailingId = locatorValue(this, 'mailingId', i);
						const response = await request('DELETE', `/mailings/${encodeURIComponent(mailingId)}`);
						result =
							response && typeof response === 'object'
								? { cancelled: true, mailing_id: mailingId, ...unwrap(response, 'mailing') }
								: { cancelled: true, mailing_id: mailingId };
					} else if (operation === 'getTracking') {
						const mailingId = locatorValue(this, 'mailingId', i);
						const output = this.getNodeParameter('trackingOutput', i, 'contacts') as string;
						const { summary, contacts } = await getMailingTracking.call(this, mailingId, actorId);
						if (output === 'summary') result = { mailing_id: mailingId, ...summary };
						else if (output === 'both') result = { mailing_id: mailingId, summary, contacts };
						else result = contacts.map((contact) => ({ mailing_id: mailingId, ...contact }));
					} else if (operation === 'getRecentScans') {
						result = await request('GET', `/mailings/${id('mailingId')}/recent_scans`);
					} else if (operation === 'updateStatus') {
						const response = await request('PATCH', `/mailings/${id('mailingId')}/update_status`, {
							mailing: { status: this.getNodeParameter('status', i) as string },
						});
						result = simple(unwrap(response, 'mailing'), MAILING_FIELDS);
					}
				}

				// ---------------------------------------------------------------- list
				else if (resource === 'list') {
					if (operation === 'create') {
						const contacts = parseJsonParameter(this, 'contactsJson', i);
						if (!Array.isArray(contacts) || !contacts.length) {
							throw new NodeOperationError(
								this.getNode(),
								"'Recipients (JSON)' must be a non-empty array of recipient objects",
								{
									itemIndex: i,
									description:
										'Provide at least one recipient, for example [{ "first_name": "Nathan", "street_1": "123 Main St", "city": "Tempe", "state": "AZ", "zipcode": "85281" }]',
								},
							);
						}
						const cleaned = (contacts as IDataObject[]).map((contact) => {
							const out: IDataObject = {};
							for (const key of CONTACT_KEYS) {
								if (contact[key] !== undefined && contact[key] !== null && contact[key] !== '') {
									out[key] = contact[key];
								}
							}
							return out;
						});
						const response = await request('POST', '/lists', {
							list: {
								name: this.getNodeParameter('name', i) as string,
								size: cleaned.length,
								contacts: cleaned,
							},
						});
						result = unwrap(response, 'list');
					} else if (operation === 'get') {
						result = unwrap(await request('GET', `/lists/${id('listId')}`), 'list');
					} else if (operation === 'getAll') {
						result = await getMany('/lists', ['lists']);
					}
				}

				// ---------------------------------------------------------------- message
				else if (resource === 'message') {
					if (operation === 'create') {
						const response = await request('POST', '/messages', {
							message: {
								name: this.getNodeParameter('name', i) as string,
								body: this.getNodeParameter('body', i) as string,
							},
						});
						result = unwrap(response, 'message');
					} else if (operation === 'get') {
						result = unwrap(await request('GET', `/messages/${id('messageId')}`), 'message');
					} else if (operation === 'getAll') {
						const messages = await getAllMessages.call(this, actorId);
						const all = this.getNodeParameter('returnAll', i, false) as boolean;
						result = all
							? messages
							: messages.slice(0, this.getNodeParameter('limit', i, 50) as number);
					} else if (operation === 'update') {
						const updateFields = compact(
							this.getNodeParameter('updateFields', i, {}) as IDataObject,
						);
						if (!Object.keys(updateFields).length) {
							throw new NodeOperationError(this.getNode(), "No fields set in 'Update Fields'", {
								itemIndex: i,
								description: "Add at least one field to change in the 'Update Fields' parameter",
							});
						}
						const response = await request('PATCH', `/messages/${id('messageId')}`, {
							message: updateFields,
						});
						result = unwrap(response, 'message');
					}
				}

				// ---------------------------------------------------------------- card
				else if (resource === 'card') {
					if (operation === 'create') {
						const a = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
						const response = await request('POST', '/cards', {
							card: {
								name: this.getNodeParameter('name', i) as string,
								orientation: this.getNodeParameter('orientation', i) as string,
								is_blank: (a.isBlank as boolean) ?? false,
								front: {
									image_url: this.getNodeParameter('frontImageUrl', i) as string,
									full_bleed: (a.frontFullBleed as boolean) ?? true,
									image_zoom: (a.frontImageZoom as number) ?? 1,
								},
								back: {
									image_url: (a.backImageUrl as string) || null,
									full_bleed: (a.backFullBleed as boolean) ?? false,
									image_zoom: (a.backImageZoom as number) ?? 1,
									...compact({
										qr_code_url: a.backQrCodeUrl,
										qr_code_cta: a.backQrCodeCta,
										cta_font:
											a.backQrCodeUrl || a.backQrCodeCta
												? (a.backCtaFont ?? 'Roboto')
												: a.backCtaFont,
									}),
								},
							},
						});
						result = simple(unwrap(response, 'card'), CARD_FIELDS);
					} else if (operation === 'get') {
						result = unwrap(await request('GET', `/cards/${id('cardId')}`), 'card');
					} else if (operation === 'getAll') {
						result = await getMany('/cards', ['cards']);
					}
				}

				// ---------------------------------------------------------------- senderProfile
				else if (resource === 'senderProfile') {
					if (operation === 'create') {
						const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
						const styleId = locatorValue(this, 'handwritingStyleId', i);
						const response = await request('POST', '/sender_profiles', {
							sender_profile: compact({
								first_name: this.getNodeParameter('firstName', i) as string,
								last_name: this.getNodeParameter('lastName', i) as string,
								handwriting_style_id: /^\d+$/.test(styleId) ? Number(styleId) : styleId,
								street_1: this.getNodeParameter('street1', i) as string,
								city: this.getNodeParameter('city', i) as string,
								state_code: this.getNodeParameter('stateCode', i) as string,
								zipcode: String(this.getNodeParameter('zipcode', i)),
								...additional,
							}),
						});
						result = unwrap(response, 'sender_profile');
					} else if (operation === 'get') {
						result = unwrap(
							await request('GET', `/sender_profiles/${id('senderProfileId')}`),
							'sender_profile',
						);
					} else if (operation === 'getAll') {
						result = await getMany('/sender_profiles', ['sender_profiles']);
					} else if (operation === 'update') {
						const updateFields = compact(
							this.getNodeParameter('updateFields', i, {}) as IDataObject,
						);
						if (!Object.keys(updateFields).length) {
							throw new NodeOperationError(this.getNode(), "No fields set in 'Update Fields'", {
								itemIndex: i,
								description: "Add at least one field to change in the 'Update Fields' parameter",
							});
						}
						const response = await request('PATCH', `/sender_profiles/${id('senderProfileId')}`, {
							sender_profile: updateFields,
						});
						result = unwrap(response, 'sender_profile');
					} else if (operation === 'delete') {
						const senderProfileId = locatorValue(this, 'senderProfileId', i);
						await request('DELETE', `/sender_profiles/${encodeURIComponent(senderProfileId)}`);
						result = { deleted: true };
					}
				}

				// ---------------------------------------------------------------- handwritingStyle
				else if (resource === 'handwritingStyle' && operation === 'getAll') {
					result = await getMany('/handwriting_styles', ['handwriting_styles']);
				}

				// ---------------------------------------------------------------- subUser
				else if (resource === 'subUser') {
					if (operation === 'create') {
						const body = parseJsonParameter(this, 'subUserBody', i);
						if (!body || typeof body !== 'object' || Array.isArray(body)) {
							throw new NodeOperationError(
								this.getNode(),
								"'Request Body (JSON)' must be a JSON object",
								{
									itemIndex: i,
									description:
										'Wrap the fields in curly braces, for example { "sub_user": { ... } }',
								},
							);
						}
						result = unwrap(await request('POST', '/sub_users', body as IDataObject), 'sub_user');
					} else if (operation === 'get') {
						const subUserId = encodeURIComponent(this.getNodeParameter('subUserId', i) as string);
						result = unwrap(await request('GET', `/sub_users/${subUserId}`), 'sub_user');
					} else if (operation === 'getAll') {
						result = await getMany('/sub_users', ['sub_users', 'users']);
					}
				}

				// ---------------------------------------------------------------- account
				else if (resource === 'account') {
					if (operation === 'getAssets') {
						result = unwrap(await request('GET', '/assets'), 'assets');
					} else if (operation === 'getPaymentStatus') {
						result = await request('GET', '/payments/payment_method_status');
					} else if (operation === 'charge') {
						const amountCents = this.getNodeParameter('amountCents', i) as number;
						if (!Number.isInteger(amountCents) || amountCents <= 0) {
							throw new NodeOperationError(
								this.getNode(),
								"'Amount (Cents)' must be a whole number greater than 0",
								{
									itemIndex: i,
									description:
										"Enter the amount in cents in the 'Amount (Cents)' parameter, for example 1500 for $15.00",
								},
							);
						}
						result = await request('POST', '/payments/charge', {
							amount_cents: amountCents,
							description: this.getNodeParameter('chargeDescription', i) as string,
						});
					}
				}

				// ---------------------------------------------------------------- integration
				else if (resource === 'integration' && operation === 'verify') {
					result = await request('POST', '/integrations/verify', {
						integration: {
							integration_provider_id: this.getNodeParameter('integrationProviderId', i) as string,
							connect_code: this.getNodeParameter('connectCode', i) as string,
							user_id: this.getNodeParameter('connectUserId', i) as string,
						},
					});
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`The operation "${operation}" is not supported for resource "${resource}"`,
						{ itemIndex: i },
					);
				}

				if (result === undefined || result === null || typeof result !== 'object') {
					result = { success: true };
				}
				push(result, [i]);
			} catch (error) {
				if (this.continueOnFail()) {
					push({ error: (error as Error).message }, [i]);
					continue;
				}
				throw asNodeError(this, error, i);
			}
		}

		return [returnData];
	}
}
