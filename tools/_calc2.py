import io, re

t = io.open(r'D:\Desktop\田野里的小白花\_novel.txt', encoding='utf-8').read()
lines = t.split('\n')
secs = {'1985': (4, 9), '1990默': (11, 19), '1969': (22, 37), '1990罪': (39, 52), '2018': (55, 68), '2026': (70, 85)}
for k, (a, b) in secs.items():
    seg = '\n'.join(lines[a - 1:b])
    print(k, 'chars', len(seg), 'hanzi', len(re.findall(r'[\u4e00-\u9fff]', seg)))

# audio budget
for kbps in (64, 96, 128):
    print(kbps, 'kbps, 3min track =', round(kbps * 180 / 8 / 1024, 1), 'MB; 10 tracks =', round(10 * kbps * 180 / 8 / 1024, 1), 'MB')
