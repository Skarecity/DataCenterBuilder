"""Arrays, virtualizer nodes and expansion drawers."""
from __future__ import annotations

from geometry import Geo, Model
from kit import (BODY_W, REAR_LIP, U, backplane, battery, board, builds, cage, carrier, dimm_bank, drive_cage, ears, end_caps, fan,
                 heatsink, inlet, lay_out, lid, mesh_bezel, op_panel, pcie_card, port_block, processor, psu, rear_wall, sheet,
                 spread, style, tray)
from servers import x86_inside_2u, x86_rear_2u, x86_rear_wall_2u

CARD_NAMES = {'fc4': 'Fibre Channel host adapter, 4 ports', 'fc2': 'Fibre Channel host adapter, 2 ports', 'eth2': 'Ethernet host adapter, 2 ports',
              'eth4': 'Ethernet adapter, 4 copper ports', 'sas2': 'SAS adapter for expansion drawers', 'qsfp2': '100 Gb Ethernet adapter, 2 ports',
              'blank': 'Empty slot, covered', 'cxp2': 'Cable adapter'}


def drive_front(m: Model, st, *, rows=1, count=24, wide=False, group=1, one='Flash module', many='Flash modules', depth=0.110, y0=0.0058, total=None):
    """Caps, trim and a full-width set of upright drives."""
    h = m.h
    trim = end_caps(st, h)
    row_h = (h - 0.0120) / rows
    for r in range(rows + 1):
        y, t = (0.0006, 0.0048) if r == 0 else (h - 0.0066, 0.0060) if r == rows else (r * row_h + 0.0036, 0.0044)
        trim.box(st['bezel'], (0, y, -0.0004), (0.436, t, 0.0195), bevel=0.0012)
    for s in (-1, 1):
        trim.box(st['bezel'], (s * 0.2125, 0.0056, -0.0010), (0.0100, h - 0.0122, 0.018), skip='back')
    m.part('front', 'chassis', 'Front frame and status lights', trim, explode=(0, 0, 0.40))
    cols = count // rows
    pitch = 0.4140 / cols
    tall = row_h - 0.0044
    cage_ = Geo()
    for r in range(rows):
        cage_.add(drive_cage(st, 0.418, tall + 0.002, depth, y0 - 0.0008 + r * row_h, z=-0.0212))
    m.part('drive-cage', 'backplane', 'Drive cage', cage_, inside=True)
    unit = carrier(pitch - 0.0006, tall, depth, st, wide=wide)
    lay_out(m, 'drive', 'drive', one, many, unit, [(x[0], y0 + r * row_h, -0.0012) for r in reversed(range(rows)) for x in spread(cols, pitch, 0, 0)],
            group=group, explode=(0, 0, 0.24))
    return depth + 0.004


def canister(m: Model, st, cid, name, cx, y, w, h, zf, rear, *, cards, ports=(), xs=(), upright=False, fans=4, cpus=2, dimms=(4, 8, 4),
             batteries=(), cell=(0.060, 0.030, 0.10), go=(0, 0, -0.5), lift=0.10, seed=1, component_prefix=True, deep_ports=True):
    """One controller: a drawer pulled from the rear, holding everything a small server has plus a battery that keeps
    power on long enough to save the cache.

    cards: adapter kinds, at the positions `xs` relative to the canister's centre. ports: (cage, count, kind, x, y).
    batteries: (x, y) of cells in the rear face, or 'front' to sit beside the fans.
    """
    length, t = zf - rear, 0.0010
    wx = lambda x: cx + x
    card_y, card_h = (0.0050, h - 0.0100) if upright else (h - 0.0215, 0.0186)
    holes = []
    for x in xs:
        holes.append((x, card_y + 0.0008, 0.0170, card_h - 0.002) if upright else (x, card_y + 0.0008, 0.074, card_h - 0.002))
    holes += [(bx, by, cell[0], cell[1]) for bx, by in batteries if bx != 'front']
    shell = Geo()
    shell.box(st['body'], (cx, y, zf), (w, t, length))
    for s in (-1, 1):
        shell.box(st['body'], (cx + s * (w / 2 - t / 2), y + t, zf), (t, h - t - 0.0006, length), skip='under')
    shell.add(rear_wall(Geo(), 'perf_steel' if st['touch'] == 'touch_blue' else st['body'], 0, h - 0.0010, holes, w=w), (cx, y, rear + 0.0008))
    face = Geo()
    for s in (-1, 1):  # paired levers that lock the drawer home
        face.box(st['touch'], (s * (w / 2 - 0.0060), h * 0.18, 0.0095), (0.0060, h * 0.58, 0.0110), bevel=0.0012, skip='back')
        face.box('steel_bright', (s * (w / 2 - 0.0150), h * 0.10, 0.0026), (0.0100, h * 0.20, 0.0026), skip='back')
    for k, c in enumerate(('led_green', 'led_blue', 'led_amber')):
        face.panel(c, (w / 2 - 0.016, h * (0.50 + 0.12 * k), 0.0004), (0.0024, 0.0018))
    for k, (kind, count, port_kind, px, py) in enumerate(ports):
        cw, ch, _ = _cage_size(kind)
        face.box('steel_bright', (-px, py - 0.0016, 0.0012), (count * (cw + 0.0009) + 0.004, ch + 0.0032, 0.0012), skip='back')
        if port_kind:
            face.add(port_block(kind, count, 1, port_kind=port_kind, pitch=(cw + 0.0009, ch), prefix=f'{port_kind}{k}-'), (-px, py, 0.0042))
        else:
            for j in range(count):
                face.add(cage(kind), (-px + (j - (count - 1) / 2) * (cw + 0.0009), py, 0.0042))
    shell.add(face, (cx, y, rear), turn=180)
    clear_c = [(0, -0.02, w, 0.27)]
    shell.add(board(w - 0.006, length - 0.030, seed=seed, parts=16, keep_clear=clear_c), (cx, y + t + 0.0006, zf - 0.012))
    m.part(cid, 'controller', name, shell, explode=go, ports=f'{cid}-')
    base, up = y + 0.0042, lambda v: (go[0], go[1] + v, go[2])
    fan_h = min(h - 0.0085, 0.066)
    fan_w = min(0.060 if h > 0.06 else 0.040, w / (fans + (1.6 if ('front', 0) in batteries else 0.1)))
    shift = 0.036 if ('front', 0) in batteries else 0.0
    row = Geo()
    for x in spread(fans, fan_w + 0.0008, 0, 0, shift):
        row.add(fan(fan_w, fan_h, 0.050, st, seg=14 if fans > 3 else 16), x)
    m.part(f'{cid}-fans', 'fan', f'{name}: fan modules', row, (cx, base, zf - 0.0163), up(lift * 0.9), inside=True)
    cz = zf - 0.095
    cw = 0.078 if len(dimms) == 3 else 0.074
    ph = 0.0074
    if cpus == 2:
        edge, mid = dimms[0] * ph, dimms[1] * ph
        c = mid / 2 + cw / 2 + 0.004
        banks = [(-(c + cw / 2 + 0.004 + edge / 2), dimms[0]), (0, dimms[1]), (c + cw / 2 + 0.004 + edge / 2, dimms[2])]
        chips = [-c, c]
    else:
        c = cw / 2 + 0.004 + dimms[0] * ph / 2
        banks, chips = [(-c, dimms[0]), (c, dimms[1])], [0]
    mem = Geo()
    for x, n in banks:
        mem.add(dimm_bank(n, ph, st, h=min(0.0315, h - 0.010)), (x, 0, 0))
    m.part(f'{cid}-memory', 'memory', f'{name}: cache memory, {sum(n for _, n in banks)} modules', mem, (cx, base, cz), up(lift * 1.9), inside=True)
    chip = processor(cw, min(0.060, h - 0.0085), 0.100, fins=22, pipes=3)
    for k, x in enumerate(chips, 1):
        m.part(f'{cid}-processor-{k}', 'processor', f'{name}: processor' + (f' {k}' if cpus > 1 else ''), chip, (wx(x), base, cz - 0.016), up(lift * 1.2), inside=True)
    for k, (bx, by) in enumerate(batteries, 1):
        label = f'{name}: battery' + (f' {k}' if len(batteries) > 1 else '')
        if bx == 'front':
            m.part(f'{cid}-battery', 'battery', label, battery(0.066, h - 0.012, 0.070, st), (wx(-w / 2 + 0.040), base, zf - 0.012), up(lift * 0.9), inside=True)
        else:
            cellg = battery(cell[0] - 0.002, cell[1] - 0.002, cell[2], st)
            cellg.box('steel_bright', (0, cell[1] * 0.12, REAR_LIP - 0.001), (cell[0] * 0.62, 0.0040, 0.0050), bevel=0.001)
            for s in (-1, 1):
                cellg.box('steel_bright', (s * cell[0] * 0.29, cell[1] * 0.12, REAR_LIP - 0.003), (0.0040, 0.0040, 0.009), skip='front back')
            m.part(f'{cid}-battery-{k}', 'battery', label, cellg, (wx(bx), y + by + 0.001, rear), (go[0], go[1], go[2] - 0.14), 180)
    made: dict = {}
    for k, (kind, x) in enumerate(zip(cards, xs), 1):
        if kind not in made:
            c = pcie_card(kind, st, h=card_h if upright else 0.076, depth=0.135, lite=1)
            made[kind] = c if upright else Geo().add(c, (0.038, 0.0093, 0), roll=90)
        m.part(f'{cid}-slot-{k}', 'adapter', f'{name}: {CARD_NAMES[kind]}', made[kind], (wx(x), y + card_y, rear), (go[0], go[1] + lift * 0.8, go[2] - 0.10), 180, ports=f'{cid}-s{k}-')


def _cage_size(kind):
    from kit import CAGES
    return CAGES[kind]


# ---------------------------------------------------------------- IBM FlashSystem and SAN Volume Controller

@builds('flash-2u24')
def flash_2u24(m: Model):
    """Two controllers stacked in the middle of the rear, a tall power supply on each side."""
    st, h, d = style('ibm'), m.h, m.d
    rear = -(d - REAR_LIP)
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0014, h - 0.0020, [(0, 0.0014, 0.3080, h - 0.0050)] + [(s * 0.1870, 0.0020, 0.0610, 0.0820) for s in (-1, 1)])
    case.box(st['body'], (0, h / 2 - 0.0010, -0.140), (0.310, 0.0010, d - 0.154))
    for s in (-1, 1):
        case.box(st['body'], (s * 0.1555, 0.0012, -0.140), (0.0010, h - 0.0036, d - 0.154), skip='under')
    m.part('chassis', 'chassis', 'Enclosure', case)
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.50, 0))
    dz = drive_front(m, st, wide=True)
    m.part('midplane', 'backplane', 'Midplane: every module connects to both controllers', backplane(0.41, 0.070, 0.006), (0, 0, -dz - 0.024), inside=True)
    ports = [('rj45', 2, 'mgmt', 0.115, 0.0036), ('rj45', 1, 'eth', 0.066, 0.0036), ('usb', 2, '', 0.030, 0.0056), ('sas', 2, 'sas', -0.090, 0.0050)]
    for n, y, go, seed in ((1, 0.0446, (0, 0.16, -0.46), 41), (2, 0.0016, (0, 0, -0.98), 42)):
        canister(m, st, f'canister-{n}', f'Controller {n}', 0, y, 0.3060, 0.0405, -0.148, rear, cards=['fc4', 'eth2', 'fc4'], xs=[0.098, 0.004, -0.090],
                 ports=ports, fans=4, batteries=[('front', 0)], go=go, seed=seed)
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', psu(0.0600, 0.0815, 0.420, st, 'c14', upright=True), [(0.1870, 0.0022, -d), (-0.1870, 0.0022, -d)],
            explode=(0, 0, -0.30), turn=180, ports=lambda n: f'psu{n}-')


BIG_CARDS = ['fc4', 'fc4', 'eth2', 'fc4', 'fc4', 'fc4', 'eth2', 'blank']
BIG_XS = [0.1640 - 0.0215 * k for k in range(4)] + [-0.0995 - 0.0215 * k for k in range(4)]
BIG_PORTS = [('rj45', 2, 'mgmt', 0.055, 0.0080), ('rj45', 1, 'eth', 0.014, 0.0080), ('usb', 2, '', -0.018, 0.0100), ('serial', 1, '', -0.052, 0.0090)]


@builds('flash-4u48')
def flash_4u48(m: Model):
    """Two 2U controllers, each with its own pair of supplies down one side and two batteries that slide out of the rear."""
    st, h, d = style('ibm'), m.h, m.d
    rear, ch = -(d - REAR_LIP), 0.0850
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0014, h - 0.0020, [(-0.0320, 0.0018, 0.3700, h - 0.0056)] + [(0.1865, 0.0018 + 0.0432 * k, 0.0600, 0.0410) for k in range(4)])
    case.box(st['body'], (0, h / 2 - 0.0014, -0.140), (0.436, 0.0010, d - 0.154))
    case.box(st['body'], (0.1552, 0.0012, -0.140), (0.0010, h - 0.0036, d - 0.154), skip='under')
    m.part('chassis', 'chassis', 'Enclosure', case)
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.62, 0))
    dz = drive_front(m, st, rows=2, count=48, wide=True, group=4)
    m.part('midplane', 'backplane', 'Midplane: every module connects to both controllers', backplane(0.41, 0.156, 0.008), (0, 0, -dz - 0.024), inside=True)
    for n, y, go, seed in ((1, 0.0880, (0, 0.22, -0.50), 51), (2, 0.0018, (0, 0, -1.02), 52)):
        canister(m, st, f'canister-{n}', f'Controller {n}', -0.0320, y, 0.3680, ch, -0.148, rear, cards=BIG_CARDS, xs=BIG_XS, upright=True, ports=BIG_PORTS,
                 fans=5, dimms=(6, 12, 6), batteries=[(0.0400, 0.0400), (-0.0320, 0.0400)], cell=(0.0680, 0.0380, 0.120), go=go, lift=0.13, seed=seed)
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', psu(0.0590, 0.0405, 0.420, st, fan_face=False), [(0.1865, 0.0020 + 0.0432 * k, -d) for k in range(4)],
            explode=(0.10, 0, -0.34), turn=180, ports=lambda n: f'psu{n}-')


@builds('svc-node-2u')
def svc_node(m: Model):
    """The same 2U controller on its own: it owns no drives, it stands in front of other arrays."""
    st, h, d = style('ibm'), m.h, m.d
    rear = -(d - REAR_LIP)
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0014, h - 0.0020, [(-0.0320, 0.0014, 0.3700, h - 0.0050)] + [(0.1865, 0.0018 + 0.0425 * k, 0.0600, 0.0405) for k in range(2)])
    m.part('chassis', 'chassis', 'Enclosure', case)
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.48, 0))
    front = end_caps(st, h).add(mesh_bezel(st, 0.4360, h, 0.0195))
    m.part('front', 'chassis', 'Front bezel, no drive bays behind it', front, explode=(0, 0, 0.30))
    m.part('air-guide', 'chassis', 'Intake air guide', Geo().box('steel_black', (0, 0.0016, -0.026), (0.424, h - 0.0060, 0.090)).box('perf_steel', (0, 0.006, -0.0255), (0.400, h - 0.016, 0.0004), skip='back'), explode=(0, 0, 0.14), inside=True)
    canister(m, st, 'node', 'Node', -0.0320, 0.0016, 0.3680, h - 0.0044, -0.124, rear, cards=BIG_CARDS, xs=BIG_XS, upright=True, ports=BIG_PORTS,
             fans=5, dimms=(6, 12, 6), batteries=[(0.0400, 0.0400), (-0.0320, 0.0400)], cell=(0.0680, 0.0380, 0.120), go=(0, 0, 0), lift=0.13, seed=61)
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', psu(0.0590, 0.0400, 0.420, st, fan_face=False), [(0.1865, 0.0020 + 0.0425 * k, -d) for k in range(2)],
            explode=(0, 0, -0.34), turn=180, ports=lambda n: f'psu{n}-')


@builds('flash-1u12')
def flash_1u12(m: Model):
    """Twelve modules in two rows; two short controllers side by side, a supply at each outer corner."""
    st, h, d = style('ibm'), m.h, m.d
    rear = -(d - REAR_LIP)
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0014, h - 0.0020, [(s * 0.0830, 0.0014, 0.1620, h - 0.0050) for s in (-1, 1)] + [(s * 0.1925, 0.0018, 0.0500, 0.0395) for s in (-1, 1)])
    m.part('chassis', 'chassis', 'Enclosure', case)
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.38, 0))
    trim = end_caps(st, h)
    for y in (0.0006, h - 0.0038):
        trim.box(st['bezel'], (0, y, -0.0004), (0.436, 0.0032, 0.0195), bevel=0.0010)
    m.part('front', 'chassis', 'Front frame and status lights', trim, explode=(0, 0, 0.36))
    lay_out(m, 'drive', 'drive', 'Flash module', 'Flash modules', carrier(0.0176, 0.0712, 0.112, st, flat=True, wide=True),
            [(x[0], y, -0.0012) for y in (0.0220, 0.0040) for x in spread(6, 0.0722, 0, 0)], explode=(0, 0, 0.22))
    m.part('midplane', 'backplane', 'Midplane: every module connects to both controllers', backplane(0.41, 0.032, 0.004, 12), (0, 0, -0.128), inside=True)
    ports = [('rj45', 2, 'mgmt', 0.054, 0.0036), ('usb', 1, '', 0.028, 0.0056), ('sas', 2, 'sas', -0.052, 0.0050)]
    for n, x in ((1, 0.0830), (2, -0.0830)):
        canister(m, st, f'canister-{n}', f'Controller {n}', x, 0.0016, 0.1610, h - 0.0044, -0.146, rear, cards=['fc4', 'eth2'], xs=[0.036, -0.0405],
                 ports=ports, fans=2, cpus=1, dimms=(5, 5), batteries=[('front', 0)], go=(0.10 if x > 0 else -0.10, 0, -0.42), seed=70 + n)
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', psu(0.0490, 0.0390, 0.300, st, fan_face=False), [(0.1925, 0.0020, -d), (-0.1925, 0.0020, -d)],
            explode=(0, 0, -0.26), turn=180, ports=lambda n: f'psu{n}-')


# ---------------------------------------------------------------- other vendors' shapes

@builds('array-2u24')
def array_2u24(m: Model):
    """Two full-width controllers, one above the other, each with its own supply at one end."""
    st, h, d = style('generic'), m.h, m.d
    rear = -(d - REAR_LIP)
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0014, h - 0.0020, [(0, 0.0014, 0.4340, h - 0.0050)])
    m.part('chassis', 'chassis', 'Enclosure', case)
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.50, 0))
    m.part('bezel', 'chassis', 'Snap-on bezel', mesh_bezel(st, 0.4360, h - 0.0010, 0.0160, rows=2), (0, 0.0005, 0), (0, 0, 0.62))
    m.part('front', 'chassis', 'Mounting caps and status lights', end_caps(st, h), explode=(0, 0, 0.44))
    m.part('drive-cage', 'backplane', 'Drive cage', drive_cage(st, 0.4180, 0.0770, 0.104, 0.0046, z=-0.0190), inside=True)
    lay_out(m, 'drive', 'drive', 'Drive', 'Drives', carrier(0.0166, 0.0755, 0.106, st), spread(24, 0.01725, 0.0054, -0.0170), explode=(0, 0, 0.28))
    m.part('midplane', 'backplane', 'Midplane: every drive connects to both controllers', backplane(0.41, 0.070, 0.006), (0, 0, -0.138), inside=True)
    ports = [('rj45', 2, 'mgmt', -0.010, 0.0036), ('usb', 1, '', 0.026, 0.0056), ('sfp', 4, 'eth', 0.078, 0.0050), ('sas', 2, 'sas', -0.060, 0.0050)]
    for n, y, go, seed in ((1, 0.0446, (0, 0.16, -0.46), 81), (2, 0.0016, (0, 0, -0.98), 82)):
        canister(m, st, f'controller-{n}', f'Controller {n}', -0.0380, y, 0.3560, 0.0405, -0.156, rear, cards=['fc4', 'fc4', 'eth2'], xs=[0.115, 0.020, -0.075],
                 ports=ports, fans=5, batteries=[('front', 0)], go=go, seed=seed)
        m.part(f'psu-{n}', 'psu', f'Power supply {n} of 2', psu(0.0730, 0.0400, 0.320, st), (0.1790, y, -d), (go[0], go[1], go[2] - 0.22), 180, ports=f'psu{n}-')


@builds('array-3u')
def array_3u(m: Model):
    """Twenty wide flash modules in two rows; two controllers behind."""
    st, h, d = style('generic'), m.h, m.d
    rear, ch = -(d - REAR_LIP), 0.0630
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0014, h - 0.0020, [(0, 0.0014, 0.4340, h - 0.0050)])
    case.box(st['body'], (0, 0.0646, -0.180), (0.4360, 0.0010, d - 0.194))
    m.part('chassis', 'chassis', 'Enclosure', case)
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.54, 0))
    dz = drive_front(m, st, rows=2, count=20, wide=True, depth=0.150)
    m.part('midplane', 'backplane', 'Midplane: every module connects to both controllers', backplane(0.41, 0.112, 0.008, 20), (0, 0, -dz - 0.024), inside=True)
    ports = [('rj45', 2, 'mgmt', -0.055, 0.0070), ('usb', 1, '', -0.020, 0.0090), ('sfp', 4, 'eth', 0.040, 0.0090), ('serial', 1, '', -0.092, 0.0080)]
    for n, y, go, seed in ((1, 0.0662, (0, 0.20, -0.46), 91), (2, 0.0016, (0, 0, -0.96), 92)):
        canister(m, st, f'controller-{n}', f'Controller {n}', -0.0380, y, 0.3560, ch, -0.186, rear, cards=['fc4', 'fc4', 'qsfp2'], xs=[0.115, 0.020, -0.075],
                 ports=ports, fans=5, dimms=(4, 10, 4), batteries=[('front', 0)], go=go, seed=seed)
        m.part(f'psu-{n}', 'psu', f'Power supply {n} of 2', psu(0.0730, 0.0610, 0.320, st, 'c20'), (0.1790, y + 0.001, -d), (go[0], go[1], go[2] - 0.22), 180, ports=f'psu{n}-')


@builds('array-4u')
def array_4u(m: Model):
    """Dense shelf: sixty large drives loaded from above, controllers and supplies behind them."""
    st, h, d = style('generic'), m.h, m.d
    rear, ch = -(d - REAR_LIP), 0.0850
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0014, h - 0.0020, [(0, 0.0014, 0.3080, h - 0.0050)] + [(s * 0.1865, y, 0.0600, 0.0830) for s in (-1, 1) for y in (0.0020, 0.0890)])
    for k in range(5):
        case.box('steel_black', (0, 0.0012, -0.106 - 0.1080 * k), (0.4350, 0.0300, 0.0012), skip='under')
    m.part('chassis', 'chassis', 'Enclosure', case)
    m.part('cover', 'chassis', 'Top cover, removed to reach a drive', lid(st, h, d), explode=(0, 0.62, 0))
    m.part('front', 'chassis', 'Front bezel', end_caps(st, h).add(mesh_bezel(st, 0.4360, h, 0.0195, rows=2)), explode=(0, 0, 0.40))
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', fan(0.0840, 0.1050, 0.055, st, seg=22), spread(5, 0.0860, 0.0300, -0.034), explode=(0, 0, 0.24), inside=True)
    drive = Geo()
    drive.box('aluminium', (0, 0, -0.001), (0.0255, 0.1420, 0.1010), skip='under')
    drive.box(st['carrier'], (0, 0.1420, 0), (0.0262, 0.0050, 0.1030), bevel=0.0008, skip='under')
    drive.box(st['hot'], (0, 0.1470, -0.006), (0.0180, 0.0020, 0.020), skip='under').panel('led_green', (0, 0.1473, -0.090), (0.004, 0.004), 'top')
    drive.panel('label', (0, 0.1473, -0.036), (0.018, 0.046), 'top', fit=True)
    lay_out(m, 'drive', 'drive', 'Drive', 'Drives', drive, [(x[0], 0.0060, -0.1090 - 0.1080 * r) for r in range(4) for x in spread(15, 0.0284, 0, 0)], group=5, explode=(0, 0.24, 0), inside=True)
    m.part('baseboard', 'backplane', 'Drive baseboard', board(0.424, 0.436, seed=99, parts=0), (0, 0.0030, -0.107), inside=True)
    ports = [('rj45', 2, 'mgmt', 0.090, 0.0080), ('usb', 1, '', 0.055, 0.0100), ('sas', 4, 'sas', 0.000, 0.0080), ('qsfp', 2, 'eth', -0.070, 0.0080)]
    for n, y, go, seed in ((1, 0.0890, (0, 0.22, -0.34), 95), (2, 0.0016, (0, 0, -0.70), 96)):
        canister(m, st, f'controller-{n}', f'Controller {n}', 0, y, 0.3060, ch, -0.5480, rear, cards=['fc4', 'eth2', 'fc4'], xs=[0.098, 0.004, -0.090],
                 ports=ports, fans=4, cpus=1, dimms=(6, 6), go=go, lift=0.12, seed=seed)
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', psu(0.0590, 0.0820, 0.320, st, 'c20', upright=True), [(s * 0.1865, y, -d) for y in (0.0024, 0.0892) for s in (1, -1)],
            explode=(0, 0, -0.32), turn=180, ports=lambda n: f'psu{n}-')


def disk_server(m: Model, st, *, bezel: bool, noun='Drive'):
    """A 2U server whose front is twelve large drives."""
    h, d = m.h, m.d
    m.part('chassis', 'chassis', 'Chassis', ears(st, h).add(tray(st, h, d)).add(x86_rear_wall_2u(st, h, d)))
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.42, 0))
    trim, z = end_caps(st, h), -0.0010 if not bezel else -0.0170
    if not bezel:
        for y, t in ((0.0006, 0.0034), (h - 0.0044, 0.0038)):
            trim.box(st['bezel'], (0, y, -0.0004), (0.436, t, 0.0195), bevel=0.0010)
    m.part('front', 'chassis', 'Front frame and controls', trim, explode=(0, 0, 0.44))
    m.part('drive-cage', 'backplane', 'Drive cage and backplane', drive_cage(st, 0.4340, h - 0.0090, 0.150, 0.0040, z=-0.0210).add(backplane(0.42, 0.070, 0.006, 12), (0, 0, -0.178)), inside=True)
    lay_out(m, 'drive', 'drive', noun, noun + 's', carrier(0.0258, 0.1062, 0.146, st, flat=True), [(x[0], 0.0044 + 0.0264 * r, z) for r in (2, 1, 0) for x in spread(4, 0.1074, 0, 0)], explode=(0, 0, 0.26))
    if bezel:
        face = mesh_bezel(st, 0.4360, h - 0.0010, 0.0160)
        m.part('bezel', 'chassis', 'Locking bezel', face, (0, 0.0005, 0), (0, 0, 0.62))
    x86_inside_2u(m, st, z=-0.200)
    x86_rear_2u(m, st, h, d)


@builds('storage-node-2u')
def storage_node(m: Model):
    disk_server(m, style('generic'), bezel=False)


@builds('backup-appliance-2u')
def backup_appliance(m: Model):
    disk_server(m, style('generic') | dict(bezel='steel_black', mesh='hex_black', cap='steel_black'), bezel=True)


# ---------------------------------------------------------------- expansion drawers

@builds('nvme-drawer-2u')
def nvme_drawer(m: Model):
    """Twenty-four drives; two service managers at the rear, each with cable adapters back to the server."""
    st, h, d = style('ibm'), m.h, m.d
    rear = -(d - REAR_LIP)
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0014, h - 0.0020, [(s * 0.0930, 0.0040, 0.1800, 0.0780) for s in (-1, 1)] + [(s * 0.2010, 0.0060, 0.0300, 0.0240) for s in (-1, 1)])
    m.part('chassis', 'chassis', 'Enclosure', case)
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.44, 0))
    dz = drive_front(m, st, one='NVMe drive', many='NVMe drives')
    m.part('midplane', 'backplane', 'Midplane', backplane(0.41, 0.070, 0.006), (0, 0, -dz - 0.024), inside=True)
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', fan(0.0660, 0.0700, 0.050, st), spread(6, 0.0700, 0.0065, -0.1500), explode=(0, 0.16, 0.04), inside=True)
    esm = Geo()
    esm.box('steel_galv', (0, 0, 0), (0.1780, 0.0010, 0.420))
    sheet(esm, 'perf_steel', (0, 0.0012, 0), (0.1780, 0.0748), [(0.0200, 0.0030, 0.0170, 0.0680), (0.0420, 0.0030, 0.0170, 0.0680)])
    for x, k in ((0.0420, 0), (0.0200, 1)):
        esm.add(pcie_card('cxp2', st, h=0.0720, depth=0.140, lite=1), (x, 0.0016, 0.0008), prefix=f's{k}-')
    esm.add(board(0.1700, 0.400, seed=12, parts=20, keep_clear=[(0.03, 0, 0.05, 0.16), (-0.03, -0.18, 0.07, 0.07)]), (0, 0.0014, -0.006))
    esm.add(heatsink(0.0550, 0.0340, 0.0550, 16), (-0.0300, 0.0036, -0.190))
    for s in (-1, 1):
        esm.box(st['touch'], (s * 0.0780, 0.0480, 0.0100), (0.0180, 0.0130, 0.0100), bevel=0.0015, skip='back')
        esm.panel('led_green', (s * 0.0780, 0.0660, 0.0002), (0.003, 0.002))
    esm.box('plastic_black', (-0.030, 0.0100, 0.0040), (0.0400, 0.0120, 0.0040), bevel=0.001, skip='back')
    lay_out(m, 'manager', 'management', 'Service manager', '', esm, [(0.0930, 0.0050, rear), (-0.0930, 0.0050, rear)], explode=(0, 0, -0.46), turn=180, ports=lambda n: f'esm{n}-')
    unit = Geo().box('steel_galv', (0, 0, -0.0060), (0.0290, 0.0230, 0.330)).add(inlet('c14'), (0, 0.0015, 0.0)).box(st['hot'], (0, 0.0240, REAR_LIP), (0.0200, 0.0050, 0.0200), bevel=0.001)
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', unit, [(0.2010, 0.0065, rear), (-0.2010, 0.0065, rear)], explode=(0, 0, -0.30), turn=180, ports=lambda n: f'psu{n}-')


@builds('sas-drawer-2u')
def sas_drawer(m: Model):
    """Twenty-four drives; service managers side by side above two supplies."""
    st, h, d = style('ibm'), m.h, m.d
    rear = -(d - REAR_LIP)
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0014, h - 0.0020, [(s * 0.1090, y, 0.2140, 0.0400) for s in (-1, 1) for y in (0.0020, 0.0440)])
    m.part('chassis', 'chassis', 'Enclosure', case)
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.40, 0))
    dz = drive_front(m, st, one='SAS drive', many='SAS drives', depth=0.120)
    m.part('midplane', 'backplane', 'Midplane', backplane(0.41, 0.070, 0.006), (0, 0, -dz - 0.024), inside=True)
    esm = Geo()
    esm.box('steel_galv', (0, 0, 0), (0.2130, 0.0010, 0.330)).box('steel_galv', (0, 0, 0), (0.2130, 0.0390, 0.0012), skip='back')
    esm.add(port_block('sas', 3, 1, port_kind='sas', pitch=(0.0170, 0.0100)), (0.0250, 0.0080, 0.0030)).add(cage('rj45'), (-0.0200, 0.0070, 0.0030))
    for s in (-1, 1):
        esm.box(st['touch'], (s * 0.0980, 0.0050, 0.0110), (0.0080, 0.0260, 0.0120), bevel=0.0012, skip='back')
    for k in range(3):
        esm.panel('led_green', (0.0080 + 0.0170 * k, 0.0230, 0.0014), (0.003, 0.0018))
    esm.panel('perf_steel', (-0.0600, 0.0050, 0.0014), (0.0500, 0.0280))
    esm.add(board(0.2050, 0.310, seed=14, parts=22, keep_clear=[(0.02, -0.09, 0.07, 0.07)]), (0, 0.0014, -0.004)).add(heatsink(0.0500, 0.0240, 0.0500, 14), (0.0200, 0.0036, -0.100))
    lay_out(m, 'manager', 'management', 'Service manager', '', esm, [(0.1090, 0.0444, rear), (-0.1090, 0.0444, rear)], explode=(0, 0.14, -0.30), turn=180, ports=lambda n: f'esm{n}-')
    lay_out(m, 'psu', 'psu', 'Power supply with fans', 'Power supplies', psu(0.2130, 0.0390, 0.330, st), [(0.1090, 0.0022, -d), (-0.1090, 0.0022, -d)], explode=(0, 0, -0.46), turn=180, ports=lambda n: f'psu{n}-')


@builds('pcie-drawer-4u')
def pcie_drawer(m: Model):
    """More slots for a server that has run out: supplies and fans in front, two modules of six cassettes at the rear."""
    st, h, d = style('ibm'), m.h, m.d
    rear = -(d - REAR_LIP)
    modules = [(0.1290, 'left'), (-0.0480, 'right')]
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0014, h - 0.0020, [(x, 0.0060, 0.1720, 0.1600) for x, _ in modules])
    power = Geo().box('steel_black', (0, 0, 0.0004), (0.0560, 0.0700, 0.0020), skip='back')
    for s in (-1, 1):  # cord retention loops
        power.box('steel_bright', (s * 0.0240, 0.0040, REAR_LIP), (0.0030, 0.0620, 0.0030), bevel=0.0008)
        for y in (0.0040, 0.0630):
            power.box('steel_bright', (s * 0.0240, y, REAR_LIP - 0.003), (0.0030, 0.0030, 0.0092), skip='front back')
    for k in range(2):
        power.add(inlet('c14'), (0, 0.0060 + 0.0340 * k, 0.0030), prefix=f'ac{k + 1}-')
    case.add(power, (-0.1780, 0.0850, rear), turn=180)
    case.panel('perf_steel', (-0.1780, 0.0100, rear - 0.0004), (0.0640, 0.0600), 'back')
    fans_x = [-0.0530 + 0.0758 * k for k in range(4)]
    sheet(case, 'steel_galv', (0, 0.0012, -0.0200), (0.436, h - 0.0034), [(-0.1500, y, 0.1100, 0.0760) for y in (0.0060, 0.0880)] + [(x, 0.0450, 0.0752, 0.0820) for x in fans_x])
    case.panel('perf_steel', (0.0607, 0.0080, -0.0196), (0.3020, 0.0300)).panel('steel_black', (0.0607, 0.1360, -0.0196), (0.3020, 0.0300))
    case.panel('label', (0.1600, 0.1420, -0.0194), (0.0500, 0.0180), fit=True)
    m.part('chassis', 'chassis', 'Drawer', case, ports='')
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.50, 0))
    m.part('front', 'chassis', 'Mounting caps and status lights', end_caps(st, h), explode=(0, 0, 0.30))
    supply = Geo().box('steel_galv', (0, 0, -0.012), (0.1080, 0.0740, 0.330), skip='front').panel('perf_steel', (0, 0, -0.012), (0.1080, 0.0740))
    supply.box('plastic_black', (0, 0.0300, -0.0010), (0.0700, 0.0100, 0.0110), bevel=0.0015, skip='back').box(st['hot'], (0.0440, 0.0100, -0.003), (0.0100, 0.0200, 0.0090), bevel=0.001, skip='back')
    supply.panel('led_green', (-0.0440, 0.0600, -0.0118), (0.003, 0.002))
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', supply, [(-0.1500, 0.0890, -0.004), (-0.1500, 0.0070, -0.004)], explode=(0, 0, 0.44))
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', fan(0.0746, 0.0800, 0.070, st, seg=22, tab=False), [(x, 0.0460, -0.006) for x in fans_x], explode=(0, 0, 0.28))
    m.part('midplane', 'backplane', 'Midplane', Geo().box('pcb', (0, 0.006, -0.420), (0.4300, 0.156, 0.0030)), inside=True)
    kinds = [['fc4', 'eth4', 'sas2', 'fc4', 'eth2', 'cxp2'], ['fc4', 'fc4', 'eth4', 'sas2', 'eth2', 'cxp2']]
    for n, (x, side) in enumerate(modules, 1):
        frame = Geo().box('steel_galv', (0, 0, 0), (0.1710, 0.0012, 0.350))
        sheet(frame, 'steel_galv', (0, 0.0012, 0), (0.1710, 0.1570), [(-0.0710 + 0.0284 * k, 0.0180, 0.0200, 0.1200) for k in range(6)])
        frame.add(board(0.1640, 0.330, seed=20 + n, parts=12, keep_clear=[(0, -0.01, 0.16, 0.20)]), (0, 0.0060, -0.010))
        for s in (-1, 1):
            frame.box(st['touch'], (s * 0.0600, 0.0050, 0.0110), (0.0300, 0.0080, 0.0110), bevel=0.0012, skip='back')
        go = (0.05 if x > 0 else -0.05, 0, -0.34)
        m.part(f'module-{n}', 'expansion', f'Fan-out module {n} of 2: six slots', frame, (x, 0.0070, rear), go, 180)
        for k in range(6):
            kind = kinds[n - 1][k]
            card = pcie_card(kind, st, h=0.1180, depth=0.200, cassette=True, lite=1)
            m.part(f'slot-{n}{k}', 'adapter', f'Module {n}, slot {k + 1}: ' + CARD_NAMES[kind].replace('host ', '').replace(' for expansion drawers', ''), card,
                   (x + 0.0710 - 0.0284 * k, 0.0260, rear), (go[0], 0.03, -0.62), 180, ports=f'm{n}s{k + 1}-')
