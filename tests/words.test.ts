// What the inspector says about a command, in sentences: nothing the model asks for is left out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadTexts } from '../../Tarol-Language/packages/language/src/index.ts';
import { Graph, type Project } from '../app/src/model.ts';
import { words } from '../app/src/words.ts';

const model = (signIn: string) => `
context Lists
aggregate Checklist { name: String  states Draft initial, Released  event Added { name: String -> Draft }  event Published { -> Released } }
command AddChecklist creates Checklist { name: String  emits Added { name <- input.name } }
command ReleaseChecklist on Checklist { ${signIn}  transitions Draft -> Released  emits Published { } }
role Admin { can execute AddChecklist, ReleaseChecklist  can read Checklist }`;
async function said(signIn: string) {
    const r = await loadTexts([{ path: 'lists.tarol', text: model(signIn) }]); assert.deepEqual(r.diagnostics.filter(d => d.severity === 'error').map(d => d.message), []);
    return words(new Graph({ model: r.model } as Project), 'cmd:Lists.ReleaseChecklist', 'en').filter(s => s.includes('signed in'));
}
test('a command says how fresh the sign-in has to be', async () => {
    assert.deepEqual(await said(''), []);
    assert.deepEqual(await said('signIn within 90 s'), ['Whoever uses it signed in at most 1 min 30 s ago.']);
    assert.deepEqual(await said('signIn within 5 min with secondFactor'), ['Whoever uses it signed in at most 5 min ago, with a second factor.']);
    assert.deepEqual(await said('signIn within 5 min with hwk, mfa'), ['Whoever uses it signed in at most 5 min ago, with hwk or mfa.']);
});
