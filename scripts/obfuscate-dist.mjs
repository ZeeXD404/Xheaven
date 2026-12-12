import fs from 'fs';
import path from 'path';
import JavaScriptObfuscator from 'javascript-obfuscator';

const DIST_ASSETS_DIR = path.resolve(process.cwd(), 'dist', 'assets');

if (!fs.existsSync(DIST_ASSETS_DIR)) {
  console.error(`Directory not found: ${DIST_ASSETS_DIR}. Run vite build first.`);
  process.exit(1);
}

// Strip any accidental source maps anywhere in dist/
const distRoot = path.resolve(process.cwd(), 'dist');
for (const entry of fs.readdirSync(distRoot, { recursive: true, withFileTypes: true })) {
  if (entry.isFile() && entry.name.endsWith('.map')) {
    const parent = entry.parentPath || distRoot;
    fs.unlinkSync(path.join(parent, entry.name));
  }
}

const jsFiles = fs
  .readdirSync(DIST_ASSETS_DIR)
  .filter((name) => name.endsWith('.js') && !name.endsWith('.map'));

console.log(`[Xheaven Obfuscator] Obfuscating ${jsFiles.length} production bundle(s)...`);

for (const fileName of jsFiles) {
  const fullPath = path.join(DIST_ASSETS_DIR, fileName);
  const originalCode = fs.readFileSync(fullPath, 'utf-8');
  const isLargeBundle = originalCode.length > 500_000;

  const result = JavaScriptObfuscator.obfuscate(originalCode, {
    compact: true,
    controlFlowFlattening: true,
    controlFlowFlatteningThreshold: isLargeBundle ? 0.35 : 0.75,
    deadCodeInjection: true,
    deadCodeInjectionThreshold: isLargeBundle ? 0.1 : 0.3,
    debugProtection: false,
    disableConsoleOutput: true,
    identifierNamesGenerator: 'hexadecimal',
    log: false,
    numbersToExpressions: !isLargeBundle,
    renameGlobals: false,
    selfDefending: true,
    simplify: true,
    splitStrings: true,
    splitStringsChunkLength: isLargeBundle ? 12 : 6,
    stringArray: true,
    stringArrayCallsTransform: true,
    stringArrayCallsTransformThreshold: isLargeBundle ? 0.65 : 0.85,
    stringArrayEncoding: ['rc4'],
    stringArrayIndexShift: true,
    stringArrayRotate: true,
    stringArrayShuffle: true,
    stringArrayWrappersCount: isLargeBundle ? 1 : 2,
    stringArrayWrappersChainedCalls: true,
    stringArrayWrappersParametersMaxCount: 3,
    stringArrayWrappersType: 'function',
    stringArrayThreshold: 1,
    target: 'browser',
    transformObjectKeys: !isLargeBundle,
    unicodeEscapeSequence: false,
  });

  const obfuscatedCode = result.getObfuscatedCode();
  fs.writeFileSync(fullPath, obfuscatedCode, 'utf-8');
  console.log(
    `[Xheaven Obfuscator] ${fileName}: ${(originalCode.length / 1024).toFixed(1)} KB -> ${(obfuscatedCode.length / 1024).toFixed(1)} KB`,
  );
}

console.log('[Xheaven Obfuscator] Complete (zero sourcemaps, RC4 string encryption & control-flow flattening active).');
