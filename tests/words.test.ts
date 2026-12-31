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
test('a command says what its form says, a list what it searches and hides, an event what it was called', async () => {
    const r = await loadTexts([{ path: 'lists.tarol', text: `
context Lists
aggregate Checklist { key: String  name: String  event Introduced { key: String  name: String
    upcast from Named 1 { rename title to name }
    upcast from Named 2 { name <- event.key }
    -> Draft }  states Draft initial }
command AddChecklist creates Checklist { key: String  name: String  help en "A checklist has a key of its own."
  guard free: not isRole(input.key) raises KeyIsRole at key
  emits Introduced { key <- input.key  name <- input.name } }
error KeyIsRole invalid en "This is the key of a role."
list Checklists of Checklist { columns name, key hidden  search name, key }
role Admin { can execute AddChecklist  can read Checklist }` }]);
    assert.deepEqual(r.diagnostics.filter(d => d.severity === 'error').map(d => d.message), []);
    const g = new Graph({ model: r.model } as Project), all = (id: string) => words(g, id, 'en').join(' ');
    assert.match(all('cmd:Lists.AddChecklist'), /Its form says: “A checklist has a key of its own\.”/);
    assert.match(all('cmd:Lists.AddChecklist'), /Refused unless not key is a role of the model/);
    assert.match(all('list:Lists.Checklists'), /A text in name or key finds a row\. Carries key, which the page’s list doesn’t show\./);
    assert.match(all('evt:Lists.Checklist.Introduced'), /It was called Named before, and what was stored as that is read as this one\./);
});
