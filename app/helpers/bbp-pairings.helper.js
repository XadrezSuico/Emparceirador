// Executa o bbpPairings (https://github.com/BieremaBoyzProgramming/bbpPairings),
// motor de emparceiramento suíço que implementa o Sistema Holandês da FIDE
// (C.04.3, regras de 2025 em vigor desde 2026). Licença Apache-2.0: ver
// app/vendor/bbpPairings/.
//
// Há executáveis para Windows e Linux (64 bits). Em outros sistemas (macOS) o
// motor não está disponível e o programa usa o emparceiramento próprio.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { buildTrf, parsePairings } = require('./trf.helper');

const PLATFORM_DIRS = {
  'win32-x64': 'win32-x64',
  'linux-x64': 'linux-x64',
};

// Caminho do executável, ou null se não houver para este sistema. No programa
// empacotado ele fica em resources/bbpPairings, fora do app.asar (extraResources
// no electron-builder.json); no código-fonte, em app/vendor/bbpPairings.
// Depois de encontrado, o caminho fica guardado: uma falha momentânea do disco
// (antivírus, disco ocupado) não pode fazer o motor parecer "ausente neste sistema".
let found_path = null;
function executablePath() {
  if (found_path) return found_path;
  const dir = PLATFORM_DIRS[process.platform + '-' + process.arch];
  if (!dir) return null;
  const candidates = [path.join(__dirname, '..', 'vendor', 'bbpPairings', dir, 'bbpPairings.exe')];
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'bbpPairings', dir, 'bbpPairings.exe'));
  found_path = candidates.find(file => !file.includes('app.asar' + path.sep) && fs.existsSync(file)) || null;
  return found_path;
}

// Permite desligar o motor (testes do emparceiramento próprio).
let enabled = true;
function setEnabled(value) {
  enabled = Boolean(value);
}

function isAvailable() {
  return enabled && executablePath() !== null;
}

function run(executable, args, timeout) {
  return new Promise((resolve) => {
    execFile(executable, args, { timeout, windowsHide: true }, (error, stdout, stderr) => {
      resolve({ code: error ? (typeof error.code === 'number' ? error.code : -1) : 0, stdout, stderr, error });
    });
  });
}

// Pede o emparceiramento da próxima rodada. Mesmos parâmetros de buildTrf.
// Devolve:
//   { ok: 1, pairs: [[id_brancas, id_negras], ...], bye: id ou null }
//   { ok: 0, reason: 'no_pairing' }   não existe emparceiramento válido
//   { ok: 0, reason: 'unavailable' }  motor ausente neste sistema
//   { ok: 0, reason: 'error', message }
async function pair(data, { timeout = 60000 } = {}) {
  const executable = enabled ? executablePath() : null;
  if (!executable) return { ok: 0, reason: 'unavailable' };

  let dir = null;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xadrezsuico-bbp-'));
    const input = path.join(dir, 'torneio.trf');
    const output = path.join(dir, 'emparceiramento.txt');
    fs.writeFileSync(input, buildTrf(data), 'utf8');

    const result = await run(executable, ['--dutch', input, '-p', output], timeout);
    if (result.code === 1) return { ok: 0, reason: 'no_pairing' };
    if (result.code !== 0) {
      return { ok: 0, reason: 'error', message: 'bbpPairings terminou com código ' + result.code + ': ' + String(result.stderr || (result.error && result.error.message) || '').trim() };
    }
    return { ok: 1, ...parsePairings(fs.readFileSync(output, 'utf8')) };
  } catch (error) {
    return { ok: 0, reason: 'error', message: error.message };
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { pair, isAvailable, setEnabled, executablePath };

