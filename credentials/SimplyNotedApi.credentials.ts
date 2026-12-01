import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class SimplyNotedApi implements ICredentialType {
	name = 'simplyNotedApi';

	displayName = 'Simply Noted API';

	icon = {
		light: 'file:../nodes/SimplyNoted/simplynoted.png',
		dark: 'file:../nodes/SimplyNoted/simplynoted.png',
	} as const;

	documentationUrl = 'https://documenter.getpostman.com/view/3418100/2sAYHxoQAD';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Sent as the x-api-key header on every request',
		},
		{
			displayName: 'User ID',
			name: 'userId',
			type: 'string',
			default: '',
			required: true,
			description:
				'Your Simply Noted user ID, sent as the x-user-id header. Requests are scoped to this user.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://live.simplynoted.com/api/v2',
			required: true,
			description:
				'Only change this if Simply Noted gave you a sandbox or dedicated environment URL',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'x-api-key': '={{$credentials.apiKey}}',
				'x-user-id': '={{$credentials.userId}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl.replace(/\\/+$/, "")}}',
			url: '/handwriting_styles',
			method: 'GET',
		},
	};
}
