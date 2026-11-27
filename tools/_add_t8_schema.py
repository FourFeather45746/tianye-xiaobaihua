"""一次性脚本：给 _defs.json 的 node 加 T8 的七个字段。跑完即删。"""

import collections
import io
import json

PATH = 'data/schema/_defs.json'

with io.open(PATH, encoding='utf-8') as f:
    d = json.load(f, object_pairs_hook=collections.OrderedDict)

node = d['definitions']['node']
props = node['properties']

props['hotspots'] = collections.OrderedDict([
    ('description', '这一屏开放场景热点交互（T8）。只在当前节点标 true 时热点可点'),
    ('type', 'boolean'),
])
props['hintLines'] = collections.OrderedDict([
    ('description', 'hintAfter 秒无操作后淡入的提示行（T8），每行 ≤40 字'),
    ('type', 'array'),
    ('items', collections.OrderedDict([('type', 'string'), ('maxLength', 40)])),
    ('maxItems', 2),
])
props['hintAfter'] = collections.OrderedDict([
    ('description', '提示在多少秒后出现，省略则 10 秒（T8）'),
    ('type', 'number'),
    ('minimum', 3),
    ('maximum', 60),
])
props['skipTo'] = collections.OrderedDict([
    ('description', '「跳过解谜」跳到的节点 id（T8）。跳过也要播完 skipLines'),
    ('type', 'string'),
])
props['skipLines'] = collections.OrderedDict([
    ('description', '点「跳过」时播的文本（T8）'),
    ('type', 'array'),
    ('items', collections.OrderedDict([('type', 'string'), ('maxLength', 120)])),
    ('maxItems', 4),
])
props['puzzleTimer'] = collections.OrderedDict([
    ('description', '解谜计时器（T8），只显示不判失败'),
    ('type', 'object'),
    ('properties', collections.OrderedDict([
        ('seconds', collections.OrderedDict([('type', 'number'), ('minimum', 5), ('maximum', 300)])),
        ('onTimeoutTo', collections.OrderedDict([('type', 'string')])),
    ])),
    ('required', ['seconds', 'onTimeoutTo']),
    ('additionalProperties', False),
])
props['setPuzzles'] = collections.OrderedDict([
    ('description', '写解谜进度（T8）。key 必须在 P 变量白名单里，由 R18 校验'),
    ('type', 'object'),
    ('propertyNames', collections.OrderedDict([('pattern', '^p[1-6]$')])),
    ('additionalProperties', collections.OrderedDict([
        ('type', 'integer'),
        ('minimum', 0),
        ('maximum', 5),
    ])),
])

with io.open(PATH, 'w', encoding='utf-8', newline='\n') as f:
    json.dump(d, f, ensure_ascii=False, indent=2)
    f.write('\n')

print('node props:', len(props))
