// Load the vendored GPL-2.0 WMPF adaptation; do not start a CDP proxy.
const path = require('node:path');
const { createRequire } = require('node:module');
const Module = require('node:module');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../vendor/wmpfdebugger');
const choices = [path.join(root, 'node_modules'), path.resolve(root, '../../node_modules'), process.env.JH_NODE_MODULES].filter(Boolean);
const modules = choices.find(dir => fs.existsSync(path.join(dir, 'ts-node/package.json')) && fs.existsSync(path.join(dir, 'frida/package.json')));
if (!modules) throw new Error('Install dependencies first: npm install --prefix vendor/wmpfdebugger');
process.env.NODE_PATH = modules;
Module._initPaths();
const localRequire = createRequire(path.join(modules, '../package.json'));
localRequire('ts-node').register({project:path.join(root, 'tsconfig.json'),transpileOnly:true});
process.argv = [process.execPath, path.join(root,'src/index.ts'), '--auto-detect'];
require(path.join(root,'src/index.ts'));
