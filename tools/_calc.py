import re, io

t = io.open(r'D:\Desktop\田野里的小白花\_novel.txt', encoding='utf-8').read()
han = len(re.findall(r'[\u4e00-\u9fff]', t))
print('novel total chars(incl punct)', len(t), 'hanzi', han)

nodes = [62, 55, 70, 96, 58, 84, 34]
print('nodes sum', sum(nodes))
dur = [(30, 35), (28, 32), (32, 36), (38, 42), (28, 32), (38, 42), (18, 22)]
print('mainline min/max', sum(a for a, b in dur), sum(b for a, b in dur))
print('side sum', sum([10, 12, 15, 18, 12, 15, 6]))
print('options if 3 each', 14 * 3)
print('evidence sum', sum([5, 4, 5, 5, 3, 5, 2]))
print('script chars per node if 180k', round(180000 / sum(nodes), 1))

for mins in (216, 241):
    sec = mins * 60
    for nonread in (0.30, 0.35, 0.40):
        chars = sec * (1 - nonread) / 0.55
        print('%dmin nonread%d%% -> mainline %s chars; total(1.6x) %s' % (
            mins, int(nonread * 100), format(chars, ',.0f'), format(chars * 1.6, ',.0f')))

print('180k chars reading hours @0.55s', round(180000 * 0.55 / 3600, 1))
print('180k @72%% mainline', round(180000 * 0.72 * 0.55 / 3600, 1))
print('endings sum', 12 + 30 + 26 + 22 + 10)
print('art: chars*9', 9 * 9, 'scenes*5layers', 14 * 5, 'total-ish', 9 * 9 + 14 * 5 + 24 + 16 + 10)
