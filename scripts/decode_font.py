#!/usr/bin/env python3
"""Decode Chaoxing font-obfuscated text into a per-page character mapping.

Reads quiz HTML from stdin and prints JSON {"ok": true, "map": {encoded: decoded}}.
Requires fontTools and resource/font_map_table.json.
"""
import sys, os, re, json, base64, hashlib, io

try:
    from fontTools.ttLib import TTFont
except Exception as exc:
    print(json.dumps({"ok": False, "error": "fontTools is not installed: %s" % exc}))
    sys.exit(0)

KX_RADICALS_TAB = str.maketrans(
"⼀⼁⼂⼃⼄⼅⼆⼇⼈⼉⼊⼋⼌⼍⼎⼏⼐⼑⼒⼓⼔⼕⼖⼗⼘⼙⼚⼛⼜⼝⼞⼟⼠⼡⼢⼣⼤⼥⼦⼧⼨⼩⼪⼫⼬⼭⼮⼯⼰⼱⼲⼳⼴⼵⼶⼷⼸⼹⼺⼻⼼⼽⼾⼿⽀⽁⽂⽃⽄⽅⽆⽇⽈⽉⽊⽋⽌⽍⽎⽏⽐⽑⽒⽓⽔⽕⽖⽗⽘⽙⽚⽛⽜⽝⽞⽟⽠⽡⽢⽣⽤⽥⽦⽧⽨⽩⽪⽫⽬⽭⽮⽯⽰⽱⽲⽳⽴⽵⽶⽷⽸⽹⽺⽻⽼⽽⽾⽿⾀⾁⾂⾃⾄⾅⾆⾇⾈⾉⾊⾋⾌⾍⾎⾏⾐⾑⾒⾓⾔⾕⾖⾗⾘⾙⾚⾛⾜⾝⾞⾟⾠⾡⾢⾣⾤⾥⾦⾧⾨⾩⾪⾫⾬⾭⾮⾯⾰⾱⾲⾳⾴⾵⾶⾷⾸⾹⾺⾻⾼髙⾽⾾⾿⿀⿁⿂⿃⿄⿅⿆⿇⿈⿉⿊⿋⿌⿍⿎⿏⿐⿑⿒⿓⿔⿕⺠⻬⻩⻢⻜⻅⺟⻓",
"一丨丶丿乙亅二亠人儿入八冂冖冫几凵刀力勹匕匚匸十卜卩厂厶又口囗土士夂夊夕大女子宀寸小尢尸屮山巛工己巾干幺广廴廾弋弓彐彡彳心戈戶手支攴文斗斤方无日曰月木欠止歹殳毋比毛氏气水火爪父爻爿片牙牛犬玄玉瓜瓦甘生用田疋疒癶白皮皿目矛矢石示禸禾穴立竹米糸缶网羊羽老而耒耳聿肉臣自至臼舌舛舟艮色艸虍虫血行衣襾見角言谷豆豕豸貝赤走足身車辛辰辵邑酉采里金長門阜隶隹雨青非面革韋韭音頁風飛食首香馬骨高高髟鬥鬯鬲鬼魚鳥鹵鹿麥麻黃黍黑黹黽鼎鼓鼠鼻齊齒龍龜龠民齐黄马飞见母长"
)

def md5_hex(data):
    return hashlib.md5(data).hexdigest()

def hash_glyph(glyph):
    if glyph.numberOfContours <= 0:
        return ""
    parts = []
    last = 0
    for i in range(glyph.numberOfContours):
        end = glyph.endPtsOfContours[i]
        for j in range(last, end + 1):
            x, y = glyph.coordinates[j]
            flag = glyph.flags[j] & 0x01
            parts.append("%d%d%d" % (x, y, flag))
        last = end + 1
    return md5_hex("".join(parts).encode())

def main():
    html = sys.stdin.read()
    style = re.search(r'<style[^>]*id=["\']cxSecretStyle["\'][^>]*>([\s\S]*?)</style>', html, re.I)
    if not style:
        print(json.dumps({"ok": True, "map": {}}))
        return
    m = re.search(r"base64,([\w\W]+?)'", style.group(1))
    if not m:
        print(json.dumps({"ok": False, "error": "base64 font data was not found"}))
        return
    font_bytes = base64.b64decode(m.group(1))
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    table_path = os.path.join(root, 'resource', 'font_map_table.json')
    with open(table_path, 'r', encoding='utf-8') as fp:
        table = json.load(fp)
    hash_to_name = {v: k for k, v in table.items()}
    font = TTFont(io.BytesIO(font_bytes), lazy=False)
    glyf = font['glyf']
    glyph_map = {}
    for name in font.getGlyphOrder():
        if not name.startswith('uni'):
            continue
        try:
            h = hash_glyph(glyf[name])
        except Exception:
            h = ''
        if h:
            glyph_map[name] = h
    out = {}
    for name, h in glyph_map.items():
        original = hash_to_name.get(h)
        if not original or not original.startswith('uni'):
            continue
        try:
            encoded_char = chr(int(name[3:], 16))
            decoded_char = chr(int(original[3:], 16)).translate(KX_RADICALS_TAB)
        except Exception:
            continue
        if encoded_char != decoded_char:
            out[encoded_char] = decoded_char
    print(json.dumps({"ok": True, "map": out, "glyphs": len(glyph_map)}, ensure_ascii=False))

try:
    main()
except Exception as exc:
    print(json.dumps({"ok": False, "error": str(exc)}))
