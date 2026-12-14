# Сборка index.html из исходников: python3 src/build.py
import pathlib
d = pathlib.Path(__file__).parent
s = (d/'app.src.html').read_text(encoding='utf-8')
rd = lambda n: (d/n).read_text(encoding='utf-8')
for key, name in [('/*LAME*/','lame.min.js'), ('/*ENGINE*/','engine.js'), ('/*MP4MUXER*/','mp4-muxer.js'), ('/*SCENE*/','scene.js'), ('/*VIDEO*/','video.js')]:
    assert key in s, 'нет метки ' + key
    s = s.replace(key, rd(name))
(d.parent/'index.html').write_text(s, encoding='utf-8')
print('index.html собран')
