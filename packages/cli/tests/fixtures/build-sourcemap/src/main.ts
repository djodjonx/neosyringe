import { explodeAfterEdit } from './container';
import { explodePlain } from './plain';

declare const process: { argv: string[] };

if (process.argv[2] === 'container') explodeAfterEdit();
else explodePlain();
