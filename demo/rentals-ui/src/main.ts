import '@clorat/tarol-design/tokens.css';
import { createClient } from '@clorat/tarol-client';
import { mount } from 'svelte';
import App from './App.svelte';
import { signedIn } from './sign-in.js';

// The rentals host's Development sign-in (Rentals.Host/Program.cs): `Bearer dev:<user>:<roles>`, one fixed tenant.
// `?as=sam:staff` chooses the user; a real app uses @clorat/tarol-oidc here.
// the host's one development tenant (DevSignIn), a cache key of the client
const tenant = '0193f5a0-0000-7000-8000-000000000001';
const who = signedIn(new URLSearchParams(location.search).get('as'));
const token = () => `dev:${who.user}:${who.roles.join(',')}`;
const client = createClient({
  baseUrl: '/api',
  tokens: { token, tenant: () => tenant },
});
const target = document.getElementById('app');
if (target) mount(App, { target, props: { client, token, who } });
