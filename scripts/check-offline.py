"""Check bundled dictionary provenance and the real parser, without opening a workspace."""
import argparse
import hashlib
import io
import os
import sys
import json
from pathlib import Path
import struct
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'src-tauri/dictionaries'
WORDS = {'pt-BR': 'corações', 'fr-FR': 'élèves', 'es-ES': 'árboles',
         'ru-RU': 'книги', 'en-US': 'children'}


SOURCES = {'pt-BR': 'pt_BR/pt_BR', 'en-US': 'en/en_US', 'es-ES': 'es/es_ES',
           'ru-RU': 'ru_RU/ru_RU', 'fr-FR': 'fr_FR/dictionaries/fr'}


def frame(blob):
    return struct.pack('<I', len(blob)) + blob


def verify(binary=None, run=False, launcher=None):
    source = json.loads((DATA / 'sources.json').read_bytes())
    manifest = (DATA / 'payload.json').read_bytes()
    packs = json.loads(manifest)['pacotes']
    if len(packs) != len(WORDS) or {p['id'] for p in packs} != WORDS.keys():
        raise ValueError('Expected exactly five offline languages')
    image = binary.read_bytes() if binary else None
    if image is not None and manifest not in image:
        raise ValueError('Missing offline manifest')
    notices = []
    for pack in sorted(packs, key=lambda p: p['id']):
        lang = pack['id']
        filename = f"{lang}-{source['version']}"
        blob = (DATA / (filename + '.zip')).read_bytes()
        if (pack['origem'] != source['revision'] or pack['versao'] != str(source['version'])
                or len(blob) != pack['tamanho'] or hashlib.sha256(blob).hexdigest() != pack['sha256']):
            raise ValueError(filename)
        if image is not None and blob not in image:
            raise ValueError('Missing embedded archive ' + filename)
        with zipfile.ZipFile(io.BytesIO(blob)) as archive:
            notices.append(filename + '\n' + archive.read('LICENSE').decode().replace('\r\n', '\n').strip())
            data = [archive.read(lang + ext) for ext in ['.aff', '.dic']]
        for ext, content in zip(['.aff', '.dic'], data):
            if hashlib.sha256(content).hexdigest() != source['files'][SOURCES[lang] + ext]:
                raise ValueError('Unrecognized dictionary source ' + lang)
        if run:
            request = b''.join(map(frame, data)) + frame(json.dumps({'Check': [WORDS[lang], 'zzzxxyy']}).encode())
            env = os.environ.copy()
            if sys.platform == 'darwin':
                # Match the child environment in spell/worker.rs.
                env.update(MallocSpaceEfficient='1', MallocMediumZone='0', MallocNanoZone='0')
            with tempfile.TemporaryDirectory() as work:
                reply = subprocess.run([launcher or binary, '--anvil-spell-worker'], cwd=work, input=request, env=env,
                                       stdout=subprocess.PIPE, check=True, timeout=20).stdout
            replies = []
            while reply:
                size, = struct.unpack('<I', reply[:4])
                replies.append(json.loads(reply[4:4+size]))
                reply = reply[4+size:]
            if replies != ['Ready', {'Checked': [True, False]}]:
                raise ValueError((lang, replies))
        print('OK', filename)
    if (ROOT / 'ui/dictionary-notices.txt').read_text(encoding='utf8') != '\n\n'.join(notices) + '\n':
        raise ValueError('Dictionary notices out of date')


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('binary', nargs='?', type=Path)
    cli.add_argument('--run', action='store_true')
    cli.add_argument('--launcher', type=Path)
    args = cli.parse_args()
    if args.run and not args.binary:
        cli.error('--run requires an executable')
    verify(args.binary.resolve() if args.binary else None, args.run,
           args.launcher.absolute() if args.launcher else None)
