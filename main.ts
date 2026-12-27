// Sandbox entrypoint: copy the bind receipt to /output (nothing else scored).
import { copyFileSync, mkdirSync } from 'node:fs';
mkdirSync('/output', { recursive: true });
copyFileSync('/bot/PREDICTED.json', '/output/PREDICTED.json');
