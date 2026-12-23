// Writes wrangler.deploy.jsonc: the committed config plus what belongs to one account.
import { readFileSync, writeFileSync } from 'node:fs';

const { D1_DATABASE_ID, PLANNER_DOMAIN } = process.env;
if (!D1_DATABASE_ID || !PLANNER_DOMAIN) {
  console.error('Set D1_DATABASE_ID and PLANNER_DOMAIN. See README.md, "Deploy your own server".');
  process.exit(1);
}

const file = (name) => new URL(`../${name}`, import.meta.url);
const config = JSON.parse(
  readFileSync(file('wrangler.jsonc'), 'utf8')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,(\s*[}\]])/g, '$1'),
);
config.d1_databases[0].database_id = D1_DATABASE_ID;
config.routes = [{ pattern: PLANNER_DOMAIN, custom_domain: true }];
writeFileSync(file('wrangler.deploy.jsonc'), JSON.stringify(config, null, 2));
