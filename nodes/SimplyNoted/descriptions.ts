import type { IDisplayOptions, INodeProperties } from 'n8n-workflow';

type Show = NonNullable<IDisplayOptions['show']>;

function locator(
	displayName: string,
	name: string,
	searchListMethod: string,
	show: Show,
	description: string,
	required = true,
): INodeProperties {
	return {
		displayName,
		name,
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required,
		description,
		displayOptions: { show },
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod, searchable: true },
			},
			{
				displayName: 'By ID',
				name: 'id',
				type: 'string',
				placeholder: 'e.g. b8753b39-ac9a-4752-b3e0-1286bb1b4817',
			},
		],
	};
}

/**
 * Recipient address fields, shared by "Send Handwritten Card" and "Create List".
 * `fromInput` pre-fills expressions so list creation maps incoming items out of the box.
 */
function contactFields(show: Show, fromInput: boolean): INodeProperties[] {
	const d = (key: string) => (fromInput ? `={{ $json.${key} }}` : '');
	return [
		{
			displayName: 'First Name',
			name: 'firstName',
			type: 'string',
			default: d('first_name'),
			required: true,
			displayOptions: { show },
		},
		{
			displayName: 'Last Name',
			name: 'lastName',
			type: 'string',
			default: d('last_name'),
			displayOptions: { show },
		},
		{
			displayName: 'Street Address',
			name: 'street1',
			type: 'string',
			default: d('street_1'),
			required: true,
			displayOptions: { show },
		},
		{
			displayName: 'City',
			name: 'city',
			type: 'string',
			default: d('city'),
			required: true,
			displayOptions: { show },
		},
		{
			displayName: 'State',
			name: 'state',
			type: 'string',
			default: d('state'),
			required: true,
			placeholder: 'e.g. AZ',
			description: 'Two-letter state code',
			displayOptions: { show },
		},
		{
			displayName: 'ZIP Code',
			name: 'zipcode',
			type: 'string',
			default: d('zipcode'),
			required: true,
			displayOptions: { show },
		},
		{
			displayName: 'Additional Recipient Fields',
			name: 'contactAdditionalFields',
			type: 'collection',
			placeholder: 'Add Field',
			default: {},
			displayOptions: { show },
			options: [
				{
					displayName: 'Custom 1',
					name: 'custom_1',
					type: 'string',
					default: '',
					description: 'Value for the {{custom_1}} merge tag in the message',
				},
				{
					displayName: 'Custom 2',
					name: 'custom_2',
					type: 'string',
					default: '',
					description: 'Value for the {{custom_2}} merge tag in the message',
				},
				{
					displayName: 'Custom 3',
					name: 'custom_3',
					type: 'string',
					default: '',
					description: 'Value for the {{custom_3}} merge tag in the message',
				},
				{
					displayName: 'Custom 4',
					name: 'custom_4',
					type: 'string',
					default: '',
					description: 'Value for the {{custom_4}} merge tag in the message',
				},
				{
					displayName: 'Email',
					name: 'email',
					type: 'string',
					placeholder: 'e.g. nathan@example.com',
					default: '',
				},
				{
					displayName: 'Phone',
					name: 'phone',
					type: 'string',
					default: '',
				},
				{
					displayName: 'Second Recipient Email',
					name: 'second_email',
					type: 'string',
					placeholder: 'e.g. nathan@example.com',
					default: '',
				},
				{
					displayName: 'Second Recipient First Name',
					name: 'second_first_name',
					type: 'string',
					default: '',
					description: 'For households, e.g. a spouse. Included in the {{greeting}} merge tag.',
				},
				{
					displayName: 'Second Recipient Last Name',
					name: 'second_last_name',
					type: 'string',
					default: '',
				},
				{
					displayName: 'Second Recipient Phone',
					name: 'second_phone',
					type: 'string',
					default: '',
				},
				{
					displayName: 'Street Address Line 2',
					name: 'street_2',
					type: 'string',
					default: '',
				},
			],
		},
	];
}

/**
 * Recipient keys left out of a single card order. Simply Noted's order endpoint did not answer
 * within 60 seconds when the contact carried an email (seen 2026-12-04; `second_email` was not
 * tried on its own), and a card does not need one. Lists still take both.
 */
export const CARD_ORDER_OMITTED_KEYS = ['email', 'second_email'];

function withoutCardOrderOmittedKeys(fields: INodeProperties[]): INodeProperties[] {
	return fields.map((field) =>
		field.name === 'contactAdditionalFields'
			? {
					...field,
					options: (field.options as INodeProperties[]).filter(
						(option) => !CARD_ORDER_OMITTED_KEYS.includes(option.name),
					),
				}
			: field,
	);
}

function returnAll(resource: string, operation = 'getAll'): INodeProperties[] {
	const show: Show = { resource: [resource], operation: [operation] };
	return [
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			default: false,
			description: 'Whether to return all results or only up to a given limit',
			displayOptions: { show },
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			default: 50,
			typeOptions: { minValue: 1 },
			description: 'Max number of results to return',
			displayOptions: { show: { ...show, returnAll: [false] } },
		},
	];
}

const MERGE_TAG_HINT =
	'Supports merge tags: {{greeting}} (recipient first names), {{sender_first_name}}, and {{custom_1}}–{{custom_4}}';

// ---------------------------------------------------------------------------
// Resource + operations
// ---------------------------------------------------------------------------

export const resourceProperty: INodeProperties = {
	displayName: 'Resource',
	name: 'resource',
	type: 'options',
	noDataExpression: true,
	default: 'singleCard',
	options: [
		{ name: 'Account', value: 'account' },
		{ name: 'Card Design', value: 'card' },
		{ name: 'Handwriting Style', value: 'handwritingStyle' },
		{ name: 'Handwritten Card', value: 'singleCard' },
		{ name: 'List', value: 'list' },
		{ name: 'Mailing', value: 'mailing' },
		{ name: 'Message Template', value: 'message' },
		{ name: 'Partner Integration', value: 'integration' },
		{ name: 'Sender Profile', value: 'senderProfile' },
		{ name: 'Sub User', value: 'subUser' },
	],
};

export const operationProperties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['singleCard'] } },
		default: 'send',
		options: [
			{
				name: 'Send',
				value: 'send',
				description: 'Send one real handwritten card to one recipient',
				action: 'Send handwritten card',
			},
		],
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['mailing'] } },
		default: 'create',
		options: [
			{
				name: 'Cancel',
				value: 'cancel',
				description: 'Cancel a mailing that has not gone to production yet',
				action: 'Cancel mailing',
			},
			{
				name: 'Create',
				value: 'create',
				description: 'Create a new mailing that sends a card to everyone on one or more lists',
				action: 'Create mailing',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve a mailing and its status',
				action: 'Get mailing',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of mailings',
				action: 'Get many mailings',
			},
			{
				name: 'Get Recent Scans',
				value: 'getRecentScans',
				description: 'Retrieve recent QR code scans for a mailing',
				action: 'Get recent scans for mailing',
			},
			{
				name: 'Get Tracking',
				value: 'getTracking',
				description: 'Retrieve per-recipient delivery tracking for a mailing',
				action: 'Get tracking for mailing',
			},
			{
				name: 'Update Status (Sandbox)',
				value: 'updateStatus',
				description: 'Force a mailing status. Only works in sandbox accounts, for testing.',
				action: 'Update status of sandbox mailing',
			},
		],
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['list'] } },
		default: 'create',
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a new list of recipients to use in a mailing',
				action: 'Create list',
			},
			{ name: 'Get', value: 'get', description: 'Retrieve a recipient list', action: 'Get list' },
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of lists',
				action: 'Get many lists',
			},
		],
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['message'] } },
		default: 'create',
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a new reusable message template',
				action: 'Create message template',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve a message template',
				action: 'Get message template',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of message templates',
				action: 'Get many message templates',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Update a message template',
				action: 'Update message template',
			},
		],
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['card'] } },
		default: 'getAll',
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a new card design from image URLs',
				action: 'Create card design',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve a card design',
				action: 'Get card design',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of card designs',
				action: 'Get many card designs',
			},
		],
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['senderProfile'] } },
		default: 'getAll',
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a new sender profile (signer, return address and handwriting style)',
				action: 'Create sender profile',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete a sender profile permanently',
				action: 'Delete sender profile',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve a sender profile',
				action: 'Get sender profile',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of sender profiles',
				action: 'Get many sender profiles',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Update a sender profile',
				action: 'Update sender profile',
			},
		],
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['handwritingStyle'] } },
		default: 'getAll',
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of available handwriting styles',
				action: 'Get many handwriting styles',
			},
		],
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['subUser'] } },
		default: 'getAll',
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a new sub user in your account',
				action: 'Create sub user',
			},
			{ name: 'Get', value: 'get', description: 'Retrieve a sub user', action: 'Get sub user' },
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve a list of sub users',
				action: 'Get many sub users',
			},
		],
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['account'] } },
		default: 'getAssets',
		options: [
			{
				name: 'Charge Payment Method',
				value: 'charge',
				description: 'Charge the payment method on file. This moves real money.',
				action: 'Charge payment method on file',
			},
			{
				name: 'Get Assets',
				value: 'getAssets',
				description: 'Retrieve sender profiles, cards, lists and messages in one call',
				action: 'Get all account assets',
			},
			{
				name: 'Get Payment Method Status',
				value: 'getPaymentStatus',
				description: 'Check whether a payment method is on file',
				action: 'Get payment method status',
			},
		],
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['integration'] } },
		default: 'verify',
		options: [
			{
				name: 'Verify',
				value: 'verify',
				description:
					'Verify a connect code so you can act on behalf of another user. Authorized partners only.',
				action: 'Verify partner integration',
			},
		],
	},
];

// ---------------------------------------------------------------------------
// Handwritten Card: send
// ---------------------------------------------------------------------------

const sendShow: Show = { resource: ['singleCard'], operation: ['send'] };

const singleCardFields: INodeProperties[] = [
	locator('Card Design', 'cardId', 'searchCards', sendShow, 'The card artwork to print'),
	locator(
		'Sender Profile',
		'senderProfileId',
		'searchSenderProfiles',
		sendShow,
		'Who the card is from: signer, return address and handwriting style',
	),
	{
		displayName: 'Message Source',
		name: 'messageSource',
		type: 'options',
		default: 'custom',
		displayOptions: { show: sendShow },
		options: [
			{
				name: 'Write a Message',
				value: 'custom',
				description: 'Type the message, or map it in from a previous node or an AI step',
			},
			{
				name: 'Use a Message Template',
				value: 'template',
				description: 'Use a saved message template',
			},
		],
	},
	{
		displayName: 'Message',
		name: 'messageBody',
		type: 'string',
		typeOptions: { rows: 6 },
		default: '',
		required: true,
		placeholder:
			'e.g. Dear {{greeting}},\n\nThank you for your business.\n\nBest,\n{{sender_first_name}}',
		description: `The text to handwrite. ${MERGE_TAG_HINT}.`,
		displayOptions: { show: { ...sendShow, messageSource: ['custom'] } },
	},
	locator(
		'Message Template',
		'messageId',
		'searchMessages',
		{ ...sendShow, messageSource: ['template'] },
		'The saved message template to handwrite',
	),
	...withoutCardOrderOmittedKeys(contactFields(sendShow, false)),
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: sendShow },
		options: [
			{
				displayName: 'Mailing Name',
				name: 'name',
				type: 'string',
				default: '',
				description:
					'Internal name for this send. Must be unique in your account; if left empty a unique name is generated.',
			},
			{
				displayName: 'QR Code URL Override',
				name: 'qr_override_url',
				type: 'string',
				default: '',
				placeholder: 'e.g. https://example.com/offer',
				description:
					'Point the QR code on this card at a different URL than the card design default. Must include https://.',
			},
		],
	},
];

// ---------------------------------------------------------------------------
// Mailing
// ---------------------------------------------------------------------------

const mailingCreateShow: Show = { resource: ['mailing'], operation: ['create'] };

const mailingFields: INodeProperties[] = [
	{
		displayName: 'Mailing Name',
		name: 'name',
		type: 'string',
		default: '',
		required: true,
		description: 'Must be unique in your account',
		displayOptions: { show: mailingCreateShow },
	},
	locator('Card Design', 'cardId', 'searchCards', mailingCreateShow, 'The card artwork to print'),
	locator(
		'Message Template',
		'messageId',
		'searchMessages',
		mailingCreateShow,
		'The message template to handwrite on every card',
	),
	locator(
		'Sender Profile',
		'senderProfileId',
		'searchSenderProfiles',
		mailingCreateShow,
		'Who the cards are from: signer, return address and handwriting style',
	),
	{
		displayName: 'List Names or IDs',
		name: 'listIds',
		type: 'multiOptions',
		typeOptions: { loadOptionsMethod: 'getLists' },
		default: [],
		required: true,
		description:
			'The recipient lists to mail. Newly created lists need about 60 seconds of processing before they can be mailed. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: { show: mailingCreateShow },
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: mailingCreateShow },
		options: [
			{
				displayName: 'Campaign Name',
				name: 'campaign_name',
				type: 'string',
				default: '',
				description: 'Optional campaign to group this mailing under',
			},
		],
	},
	locator(
		'Mailing',
		'mailingId',
		'searchMailings',
		{
			resource: ['mailing'],
			operation: ['get', 'cancel', 'getTracking', 'getRecentScans', 'updateStatus'],
		},
		'The mailing to work with. Tip: the Send Handwritten Card action returns a mailing_id you can map here.',
	),
	{
		displayName: 'Output',
		name: 'trackingOutput',
		type: 'options',
		default: 'contacts',
		displayOptions: { show: { resource: ['mailing'], operation: ['getTracking'] } },
		options: [
			{
				name: 'One Item per Recipient',
				value: 'contacts',
				description: 'Each recipient with their delivery status',
			},
			{
				name: 'Summary Only',
				value: 'summary',
				description: 'Counts of sent, in transit, delivered and failed',
			},
			{
				name: 'Summary with Recipients',
				value: 'both',
				description: 'A single item with the summary and a contacts array',
			},
		],
	},
	{
		displayName: 'Status',
		name: 'status',
		type: 'options',
		default: 'mailed',
		displayOptions: { show: { resource: ['mailing'], operation: ['updateStatus'] } },
		options: [
			{ name: 'Cancelled', value: 'cancelled' },
			{ name: 'Failed', value: 'failed' },
			{ name: 'Mailed', value: 'mailed' },
			{ name: 'Production', value: 'production' },
			{ name: 'Submitted', value: 'submitted' },
			{ name: 'Uploading', value: 'uploading' },
		],
	},
	...returnAll('mailing'),
	{
		displayName: 'Simplify',
		name: 'simplify',
		type: 'boolean',
		default: true,
		description: 'Whether to return a simplified version of the response instead of the raw data',
		displayOptions: {
			show: { resource: ['mailing'], operation: ['create', 'get', 'getAll', 'updateStatus'] },
		},
	},
];

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

const listCreateShow: Show = { resource: ['list'], operation: ['create'] };

const listFields: INodeProperties[] = [
	{
		displayName: 'List Name',
		name: 'name',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: listCreateShow },
	},
	{
		displayName: 'Recipients',
		name: 'contactsSource',
		type: 'options',
		default: 'inputItems',
		displayOptions: { show: listCreateShow },
		options: [
			{
				name: 'One per Input Item',
				value: 'inputItems',
				description:
					'Every incoming item becomes one recipient, and all of them go into a single new list',
			},
			{
				name: 'JSON Array',
				value: 'json',
				description: 'Provide an array of recipient objects. Creates one list per input item.',
			},
		],
	},
	{
		displayName:
			'All incoming items are combined into one list. Map each field from your data below. If you use custom merge fields, every recipient needs a value.',
		name: 'listNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { ...listCreateShow, contactsSource: ['inputItems'] } },
	},
	...contactFields({ ...listCreateShow, contactsSource: ['inputItems'] }, true),
	{
		displayName: 'Recipients (JSON)',
		name: 'contactsJson',
		type: 'json',
		default:
			'[\n  {\n    "first_name": "John",\n    "last_name": "Smith",\n    "street_1": "123 Main St",\n    "city": "Tempe",\n    "state": "AZ",\n    "zipcode": "85281"\n  }\n]',
		required: true,
		description:
			'Array of recipients. Supported keys: first_name, last_name, street_1, street_2, city, state, zipcode, email, phone, second_first_name, second_last_name, second_email, second_phone, custom_1 to custom_4.',
		displayOptions: { show: { ...listCreateShow, contactsSource: ['json'] } },
	},
	locator(
		'List',
		'listId',
		'searchLists',
		{ resource: ['list'], operation: ['get'] },
		'The list to get',
	),
	...returnAll('list'),
];

// ---------------------------------------------------------------------------
// Message template
// ---------------------------------------------------------------------------

const messageFields: INodeProperties[] = [
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: { resource: ['message'], operation: ['create'] } },
	},
	{
		displayName: 'Message',
		name: 'body',
		type: 'string',
		typeOptions: { rows: 6 },
		default: '',
		required: true,
		placeholder: 'e.g. Dear {{greeting}},\n\nI hope you are well.\n\nBest,\n{{sender_first_name}}',
		description: `The text to handwrite. ${MERGE_TAG_HINT}.`,
		displayOptions: { show: { resource: ['message'], operation: ['create'] } },
	},
	locator(
		'Message Template',
		'messageId',
		'searchMessages',
		{ resource: ['message'], operation: ['get', 'update'] },
		'The message template to work with',
	),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['message'], operation: ['update'] } },
		options: [
			{
				displayName: 'Message',
				name: 'body',
				type: 'string',
				typeOptions: { rows: 6 },
				default: '',
				description: `The text to handwrite. ${MERGE_TAG_HINT}.`,
			},
			{
				displayName: 'Name',
				name: 'name',
				type: 'string',
				default: '',
			},
		],
	},
	...returnAll('message'),
];

// ---------------------------------------------------------------------------
// Card design
// ---------------------------------------------------------------------------

const cardCreateShow: Show = { resource: ['card'], operation: ['create'] };

const cardFields: INodeProperties[] = [
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: cardCreateShow },
	},
	{
		displayName: 'Orientation',
		name: 'orientation',
		type: 'options',
		default: 'landscape',
		displayOptions: { show: cardCreateShow },
		options: [
			{ name: 'Landscape', value: 'landscape' },
			{ name: 'Portrait', value: 'portrait' },
		],
	},
	{
		displayName: 'Front Image URL',
		name: 'frontImageUrl',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. https://example.com/image.png',
		description: 'Must be reachable at a public URL',
		displayOptions: { show: cardCreateShow },
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: cardCreateShow },
		options: [
			{
				displayName: 'Back CTA Font',
				name: 'backCtaFont',
				type: 'options',
				default: 'Roboto',
				options: [
					{ name: 'Anton', value: 'Anton' },
					{ name: 'Lobster', value: 'Lobster' },
					{ name: 'Oswald', value: 'Oswald' },
					{ name: 'Pacifico', value: 'Pacifico' },
					{ name: 'Roboto', value: 'Roboto' },
				],
			},
			{
				displayName: 'Back Full Bleed',
				name: 'backFullBleed',
				type: 'boolean',
				default: false,
				description: 'Whether the back image runs to the edge of the card',
			},
			{
				displayName: 'Back Image URL',
				name: 'backImageUrl',
				type: 'string',
				default: '',
				description: 'Must be reachable at a public URL',
			},
			{
				displayName: 'Back Image Zoom',
				name: 'backImageZoom',
				type: 'number',
				typeOptions: { numberPrecision: 2, minValue: 0 },
				default: 1,
			},
			{
				displayName: 'Back QR Code Call to Action',
				name: 'backQrCodeCta',
				type: 'string',
				default: '',
				placeholder: 'e.g. Scan here to learn more',
			},
			{
				displayName: 'Back QR Code URL',
				name: 'backQrCodeUrl',
				type: 'string',
				default: '',
				placeholder: 'e.g. https://example.com',
				description: 'Prints a trackable QR code on the back of the card',
			},
			{
				displayName: 'Blank Front',
				name: 'isBlank',
				type: 'boolean',
				default: false,
				description: 'Whether the front image is a blank card',
			},
			{
				displayName: 'Front Full Bleed',
				name: 'frontFullBleed',
				type: 'boolean',
				default: true,
				description: 'Whether the front image runs to the edge of the card',
			},
			{
				displayName: 'Front Image Zoom',
				name: 'frontImageZoom',
				type: 'number',
				typeOptions: { numberPrecision: 2, minValue: 0 },
				default: 1,
			},
		],
	},
	locator(
		'Card Design',
		'cardId',
		'searchCards',
		{ resource: ['card'], operation: ['get'] },
		'The card design to get',
	),
	...returnAll('card'),
	{
		displayName: 'Simplify',
		name: 'simplify',
		type: 'boolean',
		default: true,
		description: 'Whether to return a simplified version of the response instead of the raw data',
		displayOptions: { show: { resource: ['card'], operation: ['create'] } },
	},
];

// ---------------------------------------------------------------------------
// Sender profile
// ---------------------------------------------------------------------------

const senderCreateShow: Show = { resource: ['senderProfile'], operation: ['create'] };

const senderOptionalFields: INodeProperties[] = [
	{
		displayName: 'Email',
		name: 'email',
		type: 'string',
		placeholder: 'e.g. nathan@example.com',
		default: '',
	},
	{ displayName: 'Phone', name: 'phone', type: 'string', default: '' },
	{ displayName: 'Street Address Line 2', name: 'street_2', type: 'string', default: '' },
];

const senderProfileFields: INodeProperties[] = [
	{
		displayName: 'First Name',
		name: 'firstName',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: senderCreateShow },
	},
	{
		displayName: 'Last Name',
		name: 'lastName',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: senderCreateShow },
	},
	locator(
		'Handwriting Style',
		'handwritingStyleId',
		'searchHandwritingStyles',
		senderCreateShow,
		'The handwriting used for cards from this sender',
	),
	{
		displayName: 'Street Address',
		name: 'street1',
		type: 'string',
		default: '',
		required: true,
		description: 'Return address',
		displayOptions: { show: senderCreateShow },
	},
	{
		displayName: 'City',
		name: 'city',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: senderCreateShow },
	},
	{
		displayName: 'State',
		name: 'stateCode',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. AZ',
		description: 'Two-letter state code',
		displayOptions: { show: senderCreateShow },
	},
	{
		displayName: 'ZIP Code',
		name: 'zipcode',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: senderCreateShow },
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: senderCreateShow },
		options: senderOptionalFields,
	},
	locator(
		'Sender Profile',
		'senderProfileId',
		'searchSenderProfiles',
		{ resource: ['senderProfile'], operation: ['get', 'update', 'delete'] },
		'The sender profile to work with',
	),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['senderProfile'], operation: ['update'] } },
		options: [
			{ displayName: 'City', name: 'city', type: 'string', default: '' },
			{
				displayName: 'Email',
				name: 'email',
				type: 'string',
				placeholder: 'e.g. nathan@example.com',
				default: '',
			},
			{ displayName: 'First Name', name: 'first_name', type: 'string', default: '' },
			{
				displayName: 'Handwriting Style ID',
				name: 'handwriting_style_id',
				type: 'number',
				default: 1,
				description: 'Use Handwriting Style > Get Many to look up IDs',
			},
			{ displayName: 'Last Name', name: 'last_name', type: 'string', default: '' },
			{ displayName: 'Phone', name: 'phone', type: 'string', default: '' },
			{
				displayName: 'State',
				name: 'state_code',
				type: 'string',
				default: '',
				placeholder: 'e.g. AZ',
			},
			{ displayName: 'Street Address', name: 'street_1', type: 'string', default: '' },
			{ displayName: 'Street Address Line 2', name: 'street_2', type: 'string', default: '' },
			{ displayName: 'ZIP Code', name: 'zipcode', type: 'string', default: '' },
		],
	},
	...returnAll('senderProfile'),
];

// ---------------------------------------------------------------------------
// Handwriting style, sub user, account, partner integration
// ---------------------------------------------------------------------------

const miscFields: INodeProperties[] = [
	...returnAll('handwritingStyle'),
	{
		displayName: 'Sub User ID',
		name: 'subUserId',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: { resource: ['subUser'], operation: ['get'] } },
	},
	{
		displayName:
			'The public API reference does not list the fields for creating a sub user. Confirm the body below with Simply Noted before relying on it.',
		name: 'subUserNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { resource: ['subUser'], operation: ['create'] } },
	},
	{
		displayName: 'Request Body (JSON)',
		name: 'subUserBody',
		type: 'json',
		default:
			'{\n  "sub_user": {\n    "first_name": "",\n    "last_name": "",\n    "email": ""\n  }\n}',
		required: true,
		description: 'Sent as-is to POST /sub_users',
		displayOptions: { show: { resource: ['subUser'], operation: ['create'] } },
	},
	...returnAll('subUser'),
	{
		displayName: 'Amount (Cents)',
		name: 'amountCents',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 0,
		required: true,
		placeholder: 'e.g. 1500',
		description: 'Amount to charge in cents. 1500 = $15.00.',
		displayOptions: { show: { resource: ['account'], operation: ['charge'] } },
	},
	{
		displayName: 'Description',
		name: 'chargeDescription',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. Service fee for order #12345',
		displayOptions: { show: { resource: ['account'], operation: ['charge'] } },
	},
	{
		displayName: 'Integration Provider ID',
		name: 'integrationProviderId',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: { resource: ['integration'], operation: ['verify'] } },
	},
	{
		displayName: 'Connect Code',
		name: 'connectCode',
		type: 'string',
		typeOptions: { password: true },
		default: '',
		required: true,
		description: 'The code the user generated in their Simply Noted account',
		displayOptions: { show: { resource: ['integration'], operation: ['verify'] } },
	},
	{
		displayName: 'User ID',
		name: 'connectUserId',
		type: 'string',
		default: '',
		required: true,
		description: 'The Simply Noted user ID of the user being connected',
		displayOptions: { show: { resource: ['integration'], operation: ['verify'] } },
	},
];

const optionsField: INodeProperties = {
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
				'Run this request as another user (sent as the x-actor-ID header). That user must be in your account or have authorized you through a partner integration.',
		},
	],
};

export const fieldProperties: INodeProperties[] = [
	...singleCardFields,
	...mailingFields,
	...listFields,
	...messageFields,
	...cardFields,
	...senderProfileFields,
	...miscFields,
	optionsField,
];
