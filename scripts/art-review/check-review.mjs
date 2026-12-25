import { validate } from './lib.mjs';

const { errors, review, file } = validate(process.argv[2], true);
if (errors.length) { console.error('FAILED\n' + errors.join('\n')); process.exit(1); }
console.log(`REVIEW_VALID ${file} ${review.stage} ${review.verdict}`);
