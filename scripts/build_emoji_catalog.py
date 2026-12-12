"""Gera o catálogo local com a lista Unicode e anotações portuguesas do CLDR."""

import argparse
import json
from pathlib import Path


def annotation_key(emoji):
    return emoji.replace('\ufe0f', '')


def load_annotations(paths):
    entries = {}
    for path in paths:
        data = json.loads(path.read_text(encoding='utf-8'))
        annotations = next(iter(data.values()))['annotations']
        entries.update((annotation_key(emoji), annotation) for emoji, annotation in annotations.items())
    return entries


def build_catalog(source, annotations):
    version = None
    groups = {}
    for line in source.read_text(encoding='utf-8').splitlines():
        if line.startswith('# Version: '):
            version = line.removeprefix('# Version: ')
        if line.startswith('# group: '):
            group = line.removeprefix('# group: ')
            groups[group] = []
            continue
        data, _, description = line.partition('#')
        sequence, _, status = data.partition(';')
        if status.strip() not in {'fully-qualified', 'component'}:
            continue
        emoji = ''.join(chr(int(point, 16)) for point in sequence.split())
        english = description.split(maxsplit=2)[2]
        localized = annotations.get(annotation_key(emoji), {})
        name = next(iter(localized.get('tts', [])), english)
        keywords = sorted(set([english, *localized.get('default', [])]) - {name})
        groups[group].append([emoji, name, ' '.join(keywords)])
    if not version or not groups:
        raise ValueError('O arquivo de dados Unicode não é um emoji-test.txt válido.')
    return {'version': version, 'groups': groups}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('unicode', type=Path)
    parser.add_argument('annotations', type=Path, nargs='+')
    parser.add_argument('--output', type=Path, default=Path('ui/data/emoji-catalog.json'))
    args = parser.parse_args()
    catalog = build_catalog(args.unicode, load_annotations(args.annotations))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(catalog, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
