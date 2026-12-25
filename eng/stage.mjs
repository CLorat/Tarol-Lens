#!/usr/bin/env node
// The demo on a copy of the example's model, in artifacts/stage: a test that saves into the model must not write into the checkout beside this one.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
process.chdir(new URL('..', import.meta.url).pathname);
const at = 'artifacts/stage', config = JSON.parse(readFileSync('demo/tarol-lens.json', 'utf8')), from = `demo/${config.product}`;
rmSync(at, { recursive: true, force: true }); mkdirSync(at, { recursive: true });
cpSync(`${from}/tarol.json`, `${at}/tarol.json`); cpSync(`${from}/model`, `${at}/model`, { recursive: true });
delete config.product;
config.host.run = config.host.run.replace('--project ', '--project ../../demo/'); config.page.run = config.page.run.replace('--prefix ', '--prefix ../../demo/');
writeFileSync(`${at}/tarol-lens.json`, JSON.stringify(config, null, 2) + '\n');
