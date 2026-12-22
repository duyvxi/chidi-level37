# -*- coding: utf-8 -*-
"""把 gen_map_v5.py 导出的地图数据写成 src/sim/platforms.ts（与游戏同结构）。
运行：python scripts/map/export_src_platforms.py   （需先跑 gen_map_v5.py 生成 map_v5.generated.json）
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC_JSON = os.path.join(HERE, 'map_v5.generated.json')
OUT_TS = os.path.join(ROOT, 'src', 'sim', 'platforms.ts')

HEADER = """/**
 * 落点平台数据表（330 个落点/钥匙平台 + 3 个 3m 高台 = 333 条）— 由 scripts/map/gen_map_v5.py 同源生成，勿手改坐标。
 * 方案 v1.3 四倍扩图（680m）+ 改版 v1.4 平台面积再 ×1.5：坐标 ×2、尺寸 ×√2×√1.5、面积 ×3。
 * 形状：rect = 旋转矩形（cx,cz 中心，w×h，rot 为角度，逆时针为正）；circle = 圆（r）。
 * high: true = 3m 高台（由 world.HIGH_ZONES 另行建模，不参与 PLATFORM_ZONES）；key: true = 钥匙台。
 */
export interface PlatformDef {
  id: string;
  module: string;
  shape: 'rect' | 'circle';
  cx: number;
  cz: number;
  w?: number;
  h?: number;
  r?: number;
  rot: number;
  high?: boolean;
  key?: boolean;
}

export const PLATFORMS: PlatformDef[] = [
"""


def main():
    data = json.load(open(SRC_JSON, encoding='utf-8'))
    plats = data['platforms']
    lines = [HEADER]
    for p in plats:
        kind = p['type']
        if kind == 'circle':
            body = f"id: '{p['id']}', module: '{p['module']}', shape: 'circle', cx: {p['cx']}, cz: {p['cz']}, r: {p['r']}"
        else:
            body = f"id: '{p['id']}', module: '{p['module']}', shape: 'rect', cx: {p['cx']}, cz: {p['cz']}, w: {p['w']}, h: {p['h']}"
        body += f", rot: {p.get('rot', 0)}"
        if p.get('high'):
            body += ', high: true'
        if p.get('key'):
            body += ', key: true'
        lines.append('  { ' + body + ' },\n')
    lines.append('];\n')
    with open(OUT_TS, 'w', encoding='utf-8') as f:
        f.write(''.join(lines))
    print(f'wrote {OUT_TS} ({len(plats)} platforms)')


if __name__ == '__main__':
    main()
