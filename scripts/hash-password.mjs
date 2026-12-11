import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
const pw = process.argv[2];
if (!pw || pw.length < 10) { console.error('Usage: npm run hash-password -- "your-password"  (min 10 chars)'); process.exit(1); }
const h = bcrypt.hashSync(pw, 12);
console.log('AUTH_PASSWORD_HASH (Vercel dashboard / production):\n' + h);
console.log('\nAUTH_PASSWORD_HASH (.env.local — "$" escaped):\n' + h.replace(/\$/g, '\\$'));
console.log('\nSESSION_SECRET=' + crypto.randomBytes(32).toString('hex'));
console.log('AGENT_TOKEN=' + crypto.randomBytes(32).toString('hex'));
