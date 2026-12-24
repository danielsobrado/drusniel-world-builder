import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// Node only: never import this from src/, or the API key would reach the browser.
const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
// Nothing else in the project reads .env. Variables that are already set win over the file.
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

// Imported after the env file, because the SDK reads ELEVENLABS_API_KEY from the environment.
const { ElevenLabsClient } = await import('@elevenlabs/elevenlabs-js');

export const elevenlabs = new ElevenLabsClient();
