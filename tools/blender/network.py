"""Fibre Channel switches and directors, Ethernet switches, routers, firewalls, load balancers, optical transport."""
from __future__ import annotations

import numpy as np

from geometry import Geo, Model
from kit import (BODY_W, CAGES, REAR_LIP, U, board, builds, cage, dimm_bank, ears, fan, heatsink, lay_out, lid, op_panel, port_block,
                 psu, rear_wall, sheet, spread, style, tray)

FACE = -0.014  # port panel, set back so that cable tabs and pull handles stay inside the machine's depth


class Facing:
    """Machines here are described with their port side towards the viewer. `rear=True` turns the whole machine round, for
    switches that are mounted with their ports to the rear aisle, next to the servers' own ports."""

    def __init__(self, m: Model, rear: bool):
        self.m, self.rear = m, rear

    def part(self, id, component, label, geo, at=(0, 0, 0), explode=(0, 0, 0), turn=0, inside=False, ports=''):
        if self.rear:
            at, turn = (-at[0], at[1], -self.m.d - at[2]), turn + 180
            explode = (-explode[0], explode[1], -explode[2])
        self.m.part(id, component, label, geo, at, explode, turn % 360, inside, ports)


def fan_tray(w, h, d, st, *, fans=1) -> Geo:
    """A pull-out fan module: faceplate, guard, handle. Handle at z = 0."""
    g = Geo()
    g.box(st['body'], (0, 0, -0.0498), (w, h, d - 0.0498), skip='front')
    g.add(fan(w, h, 0.040, st, seg=16, frame='plastic_dark', tab=False, rear=False), (0, 0, -0.0098))
    g.box('plastic_black', (w * 0.36, h * 0.14, 0), (0.0050, h * 0.72, 0.0100), bevel=0.0009, skip='back')
    g.box(st['hot'], (-w * 0.42, h * 0.20, -0.003), (0.0050, h * 0.40, 0.0070), bevel=0.0008, skip='back')
    g.panel('led_green', (-w * 0.42, h * 0.76, -0.0094), (0.0024, 0.0024))
    return g


def port_panel(m, st, f: Facing, banks, *, face_mat, h=None, extra=None):
    """The port side. banks: dicts with x, y, kind, cols, rows, port kind, optic, group, name."""
    h = h or m.h
    holes, handles = [], Geo()
    for s in (-1, 1):
        handles.box('steel_bright', (s * 0.2145, h * 0.18, 0), (0.0040, h * 0.64, 0.0036), bevel=0.0010)
        for y in (0.18, 0.74):
            handles.box('steel_bright', (s * 0.2145, h * y, -0.0036), (0.0040, h * 0.08, 0.0104), skip='front back')
    for k, b in enumerate(banks):
        w, ch, _ = CAGES[b['kind']]
        px, py = b.get('pitch') or (w + 0.0003, ch + 0.0012)
        gap, group = b.get('gap', 0.0030), b.get('group', 4)
        total = b['cols'] * px + gap * ((b['cols'] - 1) // group)
        tall = (b['rows'] - 1) * py + ch
        holes.append((b['x'], b['y'] - 0.0008, total + 0.0012, tall + 0.0016))
        b['span'] = (total, tall)
    panel = sheet(Geo(), face_mat, (0, 0.0012, FACE), (0.4376, h - 0.0034), [(x, y - 0.0012, w, t) for x, y, w, t in holes])
    panel.add(handles)
    if extra:
        panel.add(extra, (0, 0, FACE))
    return panel


def place_ports(m, f: Facing, banks, *, split=1):
    """Each bank of cages becomes one or more parts, so that ports can be pointed at."""
    n = 0
    counters: dict = {}
    for b in banks:
        total, tall = b['span']
        w, ch, _ = CAGES[b['kind']]
        px, py = b.get('pitch') or (w + 0.0003, ch + 0.0012)
        gap, group, pieces = b.get('gap', 0.0030), b.get('group', 4), b.get('split', 1)
        cols = b['cols'] // pieces
        first = counters.get(b['port'], 0)
        geo = None
        for k in range(pieces):
            start = -total / 2 + k * cols * px + gap * ((k * cols) // group)
            width = cols * px + gap * ((cols - 1) // group)
            block = port_block(b['kind'], cols, b['rows'], port_kind=b['port'], first=first, pitch=(px, py), group=group, gap=gap,
                               optic=b.get('optic'), depth=0.012, prefix=b['port'])
            block.box('nickel', (0, -0.0002, -0.013), (width - 0.0002, tall + 0.0004, 0.042), skip='front')
            if geo is not None:  # identical shape: share the mesh, keep this block's own port numbers
                twin = Geo()
                twin.__dict__.update(geo.__dict__)
                m_ports, block = block.ports, geo
                part_ports = m_ports
            else:
                geo, part_ports = block, block.ports
            count = cols * b['rows']
            name = b['name'] + (f', {first} to {first + count - 1}' if count > 1 else '')
            n += 1
            keep, geo.ports = geo.ports, part_ports
            f.part(f"ports-{n}", b.get('component', 'optics'), name, geo, (b['x'] + start + width / 2, b['y'], FACE + 0.0030), (0, 0.02, 0.10), ports='')
            geo.ports = keep
            first += count
        counters[b['port']] = first


def box_switch(m: Model, st, *, rear, banks, face_mat, asics, supplies, fans, extra=None, plug='c14', chip='ASIC', chip_kind='asic', mgmt_back=False,
               split_names=None, seed=1, fan_w=0.0560, psu_w=0.0700, host=True):
    """Any fixed-port appliance: port panel, board with its forwarding chips, a small host processor, fans and supplies opposite."""
    h, d = m.h, m.d
    f = Facing(m, rear)
    back = -(d - REAR_LIP)
    panel = port_panel(m, st, f, banks, face_mat=face_mat, extra=extra)
    n_psu, n_fan = supplies, fans
    psu_x = [0.1815, -0.1815] if n_psu == 2 else [0.1815]
    fan_x = [x[0] for x in spread(n_fan, fan_w + 0.0020, 0, 0)]
    ph = h - 0.0052
    holes = [(x, 0.0016, psu_w + 0.0006, ph + 0.0004) for x in psu_x] + [(x, 0.0016, fan_w + 0.0006, ph + 0.0004) for x in fan_x]
    case = tray(st, h, d, z0=FACE + 0.0008, rail=False).add(panel)
    rear_wall(case, st['body'], back + 0.0010, h - 0.0020, holes)
    if mgmt_back:
        x = (fan_x[0] - fan_w / 2 + psu_x[1] + psu_w / 2) / 2
        block = Geo().add(cage('rj45'), (0, 0.0040, 0)).add(cage('rj45'), (0, 0.0200, 0)).port('mgmt0', 'mgmt', (0, 0.0107, 0))
        case.add(block, (x, 0, back - 0.0020), turn=180)
    f.part('chassis', 'chassis', 'Chassis', case)
    m.part('ears', 'chassis', 'Rack mounting ears', ears(st, h))
    f.part('cover', 'chassis', 'Top cover', lid(st, h, d, z0=FACE + 0.0008, vents=()), explode=(0, 0.30, 0))
    place_ports(m, f, banks)
    bz, bl = -0.074, d - 0.074 - 0.150
    clear = [(x, bz * 0 + z - bz, w * 1.2, dd * 1.2) for x, z, w, dd in asics]
    f.part('board', 'backplane', 'Main board', board(0.424, bl, seed=seed, parts=24, keep_clear=clear + [(0.150, -bl + 0.100, 0.10, 0.10)]), (0, 0.0030, bz), inside=True)
    for k, (x, z, w, dd) in enumerate(asics, 1):
        sink = Geo().box('chip', (0, 0, 0), (w * 0.8, 0.0025, dd * 0.8), skip='under').add(heatsink(w, min(h, 0.060) - 0.0100, dd, max(8, round(w / 0.0036)), base=0.004), (0, 0.0025, 0))
        f.part(f'asic-{k}' if len(asics) > 1 else 'asic', chip_kind, chip + (f' {k} of {len(asics)}' if len(asics) > 1 else ''), sink, (x, 0.0052, z), (0, 0.13, 0), inside=True)
    if host:
        cpu = Geo().add(heatsink(0.036, 0.0200, 0.036, 9), (-0.026, 0, 0)).add(dimm_bank(2, 0.0085, st, h=0.0280, length=0.068), (0.022, 0, 0.012))
        f.part('host', 'management', 'Control processor and its memory', cpu, (0.150, 0.0052, bz - bl + 0.080), (0, 0.13, 0), inside=True)
    lay_out_facing(f, 'fan', 'fan', 'Fan module', fan_tray(fan_w, ph, 0.105, st), [(x, 0.0018, -d) for x in fan_x], (0, 0, -0.24))
    lay_out_facing(f, 'psu', 'psu', 'Power supply', psu(psu_w, ph, 0.150, st, plug), [(x, 0.0018, -d) for x in psu_x], (0, 0, -0.24), ports=True)


def lay_out_facing(f, id, component, one, geo, places, explode, ports=False):
    for k, p in enumerate(places, 1):
        n = len(places)
        f.part(f'{id}-{k}' if n > 1 else id, component, one + (f' {k} of {n}' if n > 1 else ''), geo, p, explode, 180, ports=f'{id}{k}-' if ports else '')


def lamps(cols, rows, x, y, pitch, colour='led_green') -> Geo:
    g = Geo()
    for c in range(cols):
        for r in range(rows):
            g.panel(colour, (x + (c - (cols - 1) / 2) * pitch, y + r * 0.0030, 0.0003), (0.0022, 0.0014))
    return g


# ---------------------------------------------------------------- Fibre Channel

@builds('san-switch-1u')
def san_switch(m: Model):
    extra = Geo().add(cage('rj45'), (-0.2020, 0.0050, 0.0028)).add(cage('usb'), (-0.2020, 0.0240, 0.0028)).port('mgmt0', 'mgmt', (-0.2020, 0.0117, 0.0028))
    extra.add(lamps(24, 1, -0.0080, 0.0360, 0.0149))
    banks = [dict(x=-0.0080, y=0.0100, kind='sfp', cols=24, rows=2, port='fc', optic='touch_blue', split=6, name='Fibre Channel ports'),
             dict(x=0.1920, y=0.0100, kind='qsfp', cols=2, rows=2, port='fc', optic='cable_aqua', name='Inter-switch link ports', pitch=(0.0193, 0.0114))]
    box_switch(m, style('san'), rear=True, banks=banks, face_mat='steel_bright', asics=[(0, -0.095, 0.0900, 0.0800)], supplies=2, fans=3, extra=extra,
               chip='Switching chip', seed=101, fan_w=0.0640)


@builds('san-extension-2u')
def san_extension(m: Model):
    extra = Geo().add(cage('rj45'), (-0.2000, 0.0100, 0.0028)).add(cage('rj45'), (-0.2000, 0.0300, 0.0028)).add(cage('usb'), (-0.2000, 0.0520, 0.0028)).port('mgmt0', 'mgmt', (-0.2000, 0.0167, 0.0028))
    extra.add(lamps(12, 1, -0.0900, 0.0620, 0.0149)).add(lamps(8, 1, 0.0830, 0.0620, 0.0149, 'led_amber'))
    extra.box('steel_black', (0.0080, 0.0060, 0.0008), (0.0020, 0.0740, 0.0008), skip='back')
    banks = [dict(x=-0.0900, y=0.0280, kind='sfp', cols=12, rows=2, port='fc', optic='touch_blue', split=3, name='Fibre Channel ports'),
             dict(x=0.0830, y=0.0280, kind='sfp', cols=8, rows=2, port='eth', optic='cable_aqua', split=2, name='IP extension ports'),
             dict(x=0.1800, y=0.0340, kind='qsfp', cols=2, rows=1, port='eth', optic='cable_aqua', name='40 Gb IP ports')]
    box_switch(m, style('san'), rear=True, banks=banks, face_mat='steel_bright', asics=[(-0.0900, -0.100, 0.0800, 0.0800), (0.0800, -0.100, 0.0700, 0.0800), (-0.0050, -0.240, 0.0800, 0.0900)],
               supplies=2, fans=3, extra=extra, chip='Switching, compression and encryption chip', seed=102, fan_w=0.0820)


@builds('san-director')
def san_director(m: Model):
    """Eight horizontal slots, numbered from the bottom: control processors in 1 and 2, port blades in 3, 4, 7 and 8, core
    routing blades in 5 and 6. Everything meets at a passive backplane; fans and supplies fill the opposite side."""
    st, h, d = style('san'), m.h, m.d
    f, back = Facing(m, True), -(d - REAR_LIP)
    slot_y = lambda n: 0.0130 + 0.0405 * (n - 1)
    case = tray(st, h, d, z0=FACE + 0.0008, rail=False)
    sheet(case, 'steel_bright', (0, 0.0012, FACE), (0.4376, h - 0.0034), [(0, 0.0100, 0.4260, 0.3260)])
    case.panel('perf_steel', (0, 0.3480, FACE + 0.0002), (0.4200, 0.0400))
    for n in range(1, 8):
        for s in (-1, 1):
            case.box(st['body'], (s * 0.2150, slot_y(n + 1) - 0.0022, -0.016), (0.0080, 0.0014, 0.270), skip='back')
    fans = [(s * 0.1080, 0.1200, -d) for s in (1, -1)]
    psus = spread(4, 0.1070, 0.0120, -d)[::-1]
    rear_wall(case, st['body'], back + 0.0010, h - 0.0020, [(p[0], 0.1200, 0.2060, 0.2300) for p in fans] + [(p[0], 0.0120, 0.1010, 0.0900) for p in psus])
    case.panel(st['perf'], (0, 0.3580, back - 0.0004), (0.4200, 0.0300), 'back')
    f.part('chassis', 'chassis', 'Chassis', case)
    m.part('ears', 'chassis', 'Rack mounting ears', ears(st, h))
    f.part('cover', 'chassis', 'Top cover', lid(st, h, d, z0=FACE + 0.0008), explode=(0, 0.45, 0))
    comb = Geo()
    comb.box('steel_black', (0, 0.3380, 0), (0.4300, 0.0070, 0.0120), bevel=0.0015)
    for k in range(17):
        comb.box('steel_black', ((k - 8) * 0.0260, 0.3300, -0.0004), (0.0040, 0.0082, 0.0100), skip='top back')
    f.part('comb', 'chassis', 'Cable comb', comb, explode=(0, 0.06, 0.12))
    f.part('backplane', 'backplane', 'Passive backplane joining every blade', Geo().box('pcb', (0, 0.0060, 0), (0.4280, 0.3300, 0.0050)), (0, 0, -0.312), inside=True)

    def blade(depth=0.285, parts=10, seed=1, clear=()) -> Geo:
        g = Geo().box('steel_bright', (0, 0, 0), (0.4240, 0.0375, 0.0014), bevel=0.0004)
        g.add(board(0.4000, depth, seed=seed, parts=parts, keep_clear=clear), (0, 0.0040, -0.0020))
        for s in (-1, 1):  # ejector levers
            g.box(st['touch'], (s * 0.2050, 0.0060, 0.0100), (0.0080, 0.0240, 0.0100), bevel=0.0012, skip='back')
        return g

    port = blade(seed=5, clear=[(-0.08, -0.05, 0.10, 0.12), (0.08, -0.05, 0.10, 0.12)])
    port.add(port_block('sfp', 24, 2, port_kind='fc', group=4, gap=0.0040, optic='touch_blue'), (0, 0.0078, 0.0030)).add(lamps(24, 1, 0, 0.0325, 0.0153))
    port.box('nickel', (0, 0.0070, -0.0016), (0.366, 0.0236, 0.0420), skip='front')
    for x in (-0.080, 0.080):
        port.add(heatsink(0.0800, 0.0240, 0.0900, 18), (x, 0.0062, -0.070))
    core = blade(seed=6, clear=[(-0.08, -0.05, 0.12, 0.13), (0.08, -0.05, 0.12, 0.13)])
    core.add(port_block('qsfp', 8, 2, port_kind='fc', group=2, gap=0.0080, optic='cable_aqua', prefix='icl'), (0, 0.0078, 0.0030))
    core.box('nickel', (0, 0.0070, -0.0016), (0.200, 0.0236, 0.0420), skip='front')
    for x in (-0.085, 0.085):
        core.add(heatsink(0.1000, 0.0240, 0.1100, 22, 'copper'), (x, 0.0062, -0.070))
    control = blade(seed=7, parts=16, clear=[(0.04, -0.06, 0.07, 0.08), (-0.06, -0.06, 0.06, 0.15)])
    control.add(cage('rj45'), (-0.1500, 0.0110, 0.0030)).add(cage('rj45'), (-0.1300, 0.0110, 0.0030)).add(cage('serial'), (-0.1050, 0.0130, 0.0030)).add(cage('usb'), (-0.0800, 0.0140, 0.0030))
    control.port('mgmt0', 'mgmt', (-0.1500, 0.0177, 0.0030)).panel('perf_steel', (0.0600, 0.0070, 0.0003), (0.2200, 0.0230))
    control.add(lamps(3, 2, -0.0500, 0.0160, 0.0060)).add(heatsink(0.0500, 0.0220, 0.0500, 14), (0.040, 0.0062, -0.080)).add(dimm_bank(4, 0.0085, st, h=0.0290, length=0.133), (-0.060, 0.0062, -0.070))
    f.part('control-1', 'management', 'Slot 1: control processor blade, active', control, (0, slot_y(1), FACE + 0.0016), (0, 0, 0.42), ports='s1-')
    f.part('control-2', 'management', 'Slot 2: control processor blade, standby', control, (0, slot_y(2), FACE + 0.0016), (0, 0, 0.42), ports='s2-')
    for n in (3, 4, 7, 8):
        f.part(f'blade-{n}', 'controller', f'Slot {n}: port blade, 48 Fibre Channel ports', port, (0, slot_y(n), FACE + 0.0016), (0, 0, 0.30 if n in (3, 7) else 0.52), ports=f's{n}-')
    for k, n in enumerate((5, 6), 1):
        f.part(f'core-{n}', 'asic', f'Slot {n}: core routing blade {k} of 2, with inter-chassis links', core, (0, slot_y(n), FACE + 0.0016), (0, 0, 0.62 if n == 5 else 0.42), ports=f's{n}-')
    blower = Geo().box(st['body'], (0, 0, -0.012), (0.2050, 0.2290, 0.180), skip='front')
    blower.add(fan(0.2050, 0.2290, 0.080, st, seg=32, frame=st['body'], tab=False, rear=False), (0, 0, -0.0118))
    blower.box('plastic_black', (0, 0.1080, 0), (0.0600, 0.0120, 0.0110), bevel=0.002, skip='back').box(st['hot'], (0.0800, 0.0100, -0.002), (0.0200, 0.0100, 0.010), bevel=0.0012, skip='back')
    lay_out_facing(f, 'fan', 'fan', 'Fan assembly', blower, fans, (0, 0, -0.36))
    lay_out_facing(f, 'psu', 'psu', 'Power supply', psu(0.1000, 0.0890, 0.200, st, 'c20'), psus, (0, 0, -0.32), ports=True)


# ---------------------------------------------------------------- Ethernet switches

@builds('lan-switch-48')
def lan_switch_48(m: Model):
    extra = lamps(24, 1, -0.0320, 0.0345, 0.0149).add(lamps(3, 1, 0.1810, 0.0345, 0.0195, 'led_blue'))
    banks = [dict(x=-0.0320, y=0.0100, kind='sfp', cols=24, rows=2, port='eth', split=6, name='25 Gb server ports'),
             dict(x=0.1810, y=0.0100, kind='qsfp', cols=3, rows=2, port='eth', name='100 Gb uplink ports')]
    box_switch(m, style('net'), rear=True, banks=banks, face_mat='steel_black', asics=[(0, -0.110, 0.1000, 0.0900)], supplies=2, fans=4, extra=extra, mgmt_back=True,
               chip='Switching chip', seed=110, fan_w=0.0560)


@builds('lan-switch-36q')
def lan_switch_36(m: Model):
    extra = lamps(18, 1, 0.0, 0.0345, 0.0206).add(lamps(2, 2, -0.2060, 0.0140, 0.0050, 'led_blue'))
    banks = [dict(x=0.0, y=0.0100, kind='qsfp', cols=18, rows=2, port='eth', split=6, group=3, name='100 Gb ports')]
    box_switch(m, style('net'), rear=True, banks=banks, face_mat='steel_black', asics=[(0, -0.130, 0.1200, 0.1200)], supplies=2, fans=4, extra=extra, mgmt_back=True,
               chip='Switching chip', seed=111, fan_w=0.0560, plug='c14')


@builds('lan-chassis-10u')
def lan_chassis(m: Model):
    """A modular Ethernet switch. Everything is serviced from the port side: seven horizontal slots numbered from the top,
    supervisors in 5 and 6, an upright fan tray on the left that blows across the cards, two supplies at the bottom."""
    st, h, d = style('net'), m.h, m.d
    f, back = Facing(m, False), -(d - REAR_LIP)
    cx, cw, pitch, top, bay = 0.0220, 0.3900, 0.0412, h - 0.0120, 0.1280  # card centre and width, slots, height of the supply bay
    slot_y = lambda n: top - pitch * n
    low = slot_y(7) - 0.0020
    case = tray(st, h, d, z0=FACE + 0.0008, rail=False)
    sheet(case, st['body'], (0, 0.0012, FACE), (0.4376, h - 0.0034),
          [(cx, low - 0.0012, cw + 0.0030, top - low), (-0.1985, low - 0.0012, 0.0370, top - low)] + [(s * 0.1050, 0.0050, 0.2020, 0.1130) for s in (-1, 1)])
    for n in range(1, 7):  # card guides
        for s in (-1, 1):
            case.box(st['body'], (cx + s * (cw / 2 - 0.0030), slot_y(n) - 0.0016, -0.0160), (0.0080, 0.0012, 0.4000), skip='back')
    case.box(st['body'], (0, bay - 0.0080, -0.0160), (0.4370, 0.0012, d - 0.0290), skip='front back')  # floor of the card cage
    rear_wall(case, st['body'], back + 0.0010, h - 0.0020, [])
    for s in (-1, 1):  # supplies breathe out at the rear, the fan tray through the side walls
        case.panel(st['perf'], (s * 0.1050, 0.0160, back - 0.0004), (0.1700, 0.0900), 'back')
        case.panel(st['perf'], (s * (BODY_W / 2 + 0.0003), low + 0.0200, -0.2350), (0.3600, 0.2500), 'right' if s > 0 else 'left')
        case.box('plastic_black', (s * 0.1500, 0.2700, -d + 0.0110), (0.1000, 0.0120, 0.0110), bevel=0.0020, skip='front')  # lifting handles
        for e in (-1, 1):
            case.box('plastic_black', (s * 0.1500 + e * 0.0440, 0.2705, back + 0.0005), (0.0100, 0.0110, 0.0060), skip='front back')
    case.panel('label', (0, 0.3300, back - 0.0004), (0.0900, 0.0360), 'back', fit=True)
    f.part('chassis', 'chassis', 'Chassis', case)
    m.part('ears', 'chassis', 'Rack mounting ears', ears(st, h))
    f.part('cover', 'chassis', 'Top cover', lid(st, h, d, z0=FACE + 0.0008, latch=False), explode=(0, 0.45, 0))
    f.part('backplane', 'backplane', 'Passive backplane joining every slot', Geo().box('pcb', (cx, bay, 0), (cw, top - bay - 0.0060, 0.0050)), (0, 0, -0.4300), (0, 0, 0), inside=True)

    def card(parts, seed, depth=0.3850, clear=()) -> Geo:
        g = Geo().box('steel_bright', (0, 0, 0), (cw - 0.0010, pitch - 0.0016, 0.0014), bevel=0.0004)
        g.add(board(cw - 0.0160, depth, seed=seed, parts=parts, keep_clear=clear), (0, 0.0030, -0.0020))
        for s in (-1, 1):  # ejector levers
            g.box(st['touch'], (s * (cw / 2 - 0.0050), 0.0050, 0.0100), (0.0056, 0.0280, 0.0100), bevel=0.0010, skip='back')
        return g

    def chips(g: Geo, places, size=0.0600, mat='aluminium') -> Geo:
        for x, z in places:
            g.add(heatsink(size, 0.0240, size, 12, mat), (x, 0.0052, z))
        return g

    spots = [(-0.1100, -0.1000), (0.0200, -0.1000), (0.1200, -0.2400)]
    clear = [(x, z, 0.0750, 0.0750) for x, z in spots]
    copper = card(12, 131, clear=clear)
    copper.add(port_block('rj45', 24, 2, port_kind='eth', prefix='eth', group=6, gap=0.0035, pitch=(0.0150, 0.0144)), (0, 0.0044, 0.0030))
    copper.box('nickel', (0, 0.0042, -0.0016), (0.3700, 0.0282, 0.0160), skip='front').add(lamps(24, 1, 0, 0.0344, 0.0154))
    chips(copper, spots)
    fibre = card(12, 132, clear=clear)
    fibre.add(port_block('sfp', 24, 2, port_kind='eth', prefix='eth', group=6, gap=0.0060, optic='touch_blue'), (0, 0.0070, 0.0030))
    fibre.box('nickel', (0, 0.0062, -0.0016), (0.3640, 0.0236, 0.0420), skip='front').add(lamps(24, 1, 0, 0.0335, 0.0150))
    chips(fibre, spots)
    uplink = card(12, 133, clear=clear)
    uplink.add(port_block('qsfp', 8, 2, port_kind='eth', prefix='eth', group=2, gap=0.0200, optic='cable_aqua'), (0, 0.0070, 0.0030))
    uplink.box('nickel', (0, 0.0062, -0.0016), (0.2140, 0.0236, 0.0420), skip='front').add(lamps(8, 1, 0, 0.0335, 0.0260))
    chips(uplink, spots, 0.0700)

    brain = [(-0.0600, -0.1100), (0.0600, -0.2500)]
    supervisor = card(20, 134, clear=[(x, z, 0.0900, 0.0900) for x, z in brain] + [(0.0500, -0.1050, 0.0700, 0.1500)])
    supervisor.add(cage('serial'), (-0.1550, 0.0130, 0.0030)).add(cage('rj45'), (-0.1300, 0.0110, 0.0030)).add(cage('usb'), (-0.1060, 0.0150, 0.0030)).port('mgmt0', 'mgmt', (-0.1300, 0.0177, 0.0030))
    supervisor.add(port_block('sfp', 2, 1, port_kind='eth', prefix='eth', optic='touch_blue', pitch=(0.0240, 0.0114)), (-0.0550, 0.0130, 0.0030))
    supervisor.box('nickel', (-0.0550, 0.0124, -0.0016), (0.0400, 0.0112, 0.0420), skip='front')
    supervisor.box('plastic_black', (0.0150, 0.0100, 0.0030), (0.0480, 0.0200, 0.0020), bevel=0.0005, skip='back').panel('void', (0.0150, 0.0170, 0.0032), (0.0420, 0.0044))  # memory card slot
    supervisor.panel('perf_steel', (0.1130, 0.0070, 0.0003), (0.1200, 0.0240)).add(lamps(5, 1, -0.1450, 0.0290, 0.0070)).panel('led_blue', (-0.0900, 0.0290, 0.0003), (0.0024, 0.0016))
    chips(supervisor, brain, 0.0800, 'copper')
    supervisor.add(dimm_bank(4, 0.0085, st, h=0.0290, length=0.1330), (0.0500, 0.0052, -0.0400))

    line_cards = {1: (copper, '48 copper ports, 1 Gb'), 2: (copper, '48 copper ports, 1 Gb'), 3: (copper, '48 copper ports, 1 Gb'),
                  4: (fibre, '48 optical ports, 1 or 10 Gb'), 7: (uplink, '16 uplink ports, 40 Gb')}
    out = {1: 0.30, 2: 0.52, 3: 0.30, 4: 0.52, 5: 0.40, 6: 0.62, 7: 0.30}  # staggered, so each card can be seen
    for n in range(1, 8):
        geo, what = line_cards.get(n, (supervisor, ''))
        spare = 'active' if n == 5 else 'standby'
        f.part(f'supervisor-{n - 4}' if n in (5, 6) else f'line-card-{n}', 'management' if n in (5, 6) else 'adapter',
               f'Slot {n}: supervisor card, {spare}' if n in (5, 6) else f'Slot {n}: line card, {what}', geo,
               (cx, slot_y(n), FACE + 0.0016), (0, 0, out[n]), ports=f's{n}-')

    tall = top - low - 0.0030  # the fan tray slides out like a book from a shelf
    fans = Geo().box('steel_bright', (0, 0, 0), (0.0360, tall, 0.0014), bevel=0.0004)
    fans.box('steel_galv', (0, 0.0020, -0.0014), (0.0340, 0.0020, 0.4000), skip='front').box('steel_galv', (0, tall - 0.0040, -0.0014), (0.0340, 0.0020, 0.4000), skip='front')
    fans.box('steel_galv', (0, 0.0040, -0.3994), (0.0340, tall - 0.0080, 0.0020))
    for k in range(3):
        for r in range(2):
            fans.add(fan(0.1300, 0.1380, 0.0300, st, seg=18, frame='plastic_dark', tab=False, lite=True), (-0.0150, 0.0060 + r * 0.1390, -0.0680 - k * 0.1310), turn=-90)
    fans.box('plastic_black', (0, tall * 0.36, 0.0122), (0.0100, tall * 0.28, 0.0040), bevel=0.0012)
    for e in (0.36, 0.60):
        fans.box('plastic_black', (0, tall * e + 0.0020, 0.0092), (0.0080, 0.0080, 0.0092), skip='front back')
    for y in (0.0140, tall - 0.0140):
        fans.cylinder('steel_bright', (0, y, 0.0060), 0.0050, 0.0060, seg=12, caps='near')
    fans.panel('led_green', (0, tall * 0.72, 0.0003), (0.0030, 0.0030)).box(st['hot'], (0, tall * 0.80, 0.0020), (0.0140, 0.0200, 0.0020), bevel=0.0006, skip='back')
    f.part('fan-tray', 'fan', 'Fan tray, six fans blowing across the cards', fans, (-0.1985, low + 0.0010, FACE + 0.0016), (-0.32, 0, 0.44))
    guide = Geo().box('plastic_black', (0.2305, low, -0.0124), (0.0060, top - low, 0.0050), bevel=0.0010)
    for k in range(15):  # two fingers a slot carry the patch cords out to the side
        guide.box('plastic_black', (0.2305, low + 0.0060 + k * 0.0195, 0), (0.0140, 0.0040, 0.0124), skip='back')
    f.part('cable-guide', 'chassis', 'Cable guide', guide, explode=(0.10, 0, 0.12))
    for k, s in enumerate((-1, 1), 1):
        f.part(f'psu-{k}', 'psu', f'Power supply {k} of 2', psu(0.2000, 0.1110, 0.4200, st, 'c20'), (s * 0.1050, 0.0060, 0), (0, 0, 0.46), ports=f'psu{k}-')


# ---------------------------------------------------------------- routers and appliances: ports to the front, power to the rear

@builds('router-1u')
def router(m: Model):
    extra = Geo().add(cage('rj45'), (-0.1960, 0.0060, 0.0028)).add(cage('rj45'), (-0.1960, 0.0230, 0.0028)).add(cage('usb'), (-0.1740, 0.0120, 0.0028)).port('mgmt0', 'mgmt', (-0.1960, 0.0127, 0.0028))
    for x in (0.0830, 0.1680):  # two bays for interface modules
        extra.box('steel_bright', (x, 0.0050, 0.0014), (0.0800, 0.0320, 0.0014), bevel=0.0004, skip='back').panel('perf_steel', (x, 0.0220, 0.0016), (0.0560, 0.0110))
        for s in (-1, 1):
            extra.cylinder('steel_bright', (x + s * 0.0340, 0.0280, 0.0052), 0.0034, 0.0038, seg=10, caps='near')
        for k in range(2):
            extra.add(cage('rj45' if x > 0.1 else 'sfp'), (x - 0.0100 + 0.0200 * k, 0.0070, 0.0042))
    extra.add(lamps(4, 2, -0.1740, 0.0240, 0.0040))
    banks = [dict(x=-0.1120, y=0.0060, kind='rj45', cols=4, rows=2, port='eth', name='1 Gb copper ports', pitch=(0.0162, 0.0150)),
             dict(x=-0.0120, y=0.0100, kind='sfp', cols=6, rows=2, port='eth', group=3, name='WAN and LAN optical ports')]
    box_switch(m, style('net'), rear=False, banks=banks, face_mat='steel_slate', asics=[(0, -0.120, 0.0700, 0.0700), (-0.1100, -0.120, 0.0500, 0.0600)], supplies=2, fans=4, extra=extra,
               chip='Packet processor', seed=120)


@builds('firewall-1u')
def firewall_1u(m: Model):
    st = style('net') | dict(body='steel_graphite', perf='hex_graphite')
    extra = Geo().add(cage('rj45'), (-0.1960, 0.0060, 0.0028)).add(cage('rj45'), (-0.1960, 0.0230, 0.0028)).add(cage('usb'), (-0.1730, 0.0080, 0.0028)).port('mgmt0', 'mgmt', (-0.1960, 0.0127, 0.0028))
    extra.box('touch_wine', (0.1960, 0.0040, 0.0012), (0.0300, 0.0360, 0.0012), bevel=0.0005, skip='back').add(lamps(3, 3, -0.1730, 0.0220, 0.0050))
    banks = [dict(x=-0.0850, y=0.0060, kind='rj45', cols=8, rows=2, port='eth', group=4, name='1 Gb copper ports', pitch=(0.0162, 0.0150)),
             dict(x=0.0550, y=0.0100, kind='sfp', cols=8, rows=2, port='eth', group=4, name='10 Gb optical ports'),
             dict(x=0.1450, y=0.0100, kind='qsfp', cols=2, rows=2, port='eth', name='40 Gb ports')]
    box_switch(m, st, rear=False, banks=banks, face_mat='steel_graphite', asics=[(-0.0500, -0.110, 0.0700, 0.0700), (0.0600, -0.110, 0.0700, 0.0700)], supplies=2, fans=4, extra=extra,
               chip='Security processor', seed=121)


@builds('firewall-2u')
def firewall_2u(m: Model):
    st = style('net') | dict(body='steel_graphite', perf='hex_graphite')
    extra = Geo().add(cage('rj45'), (-0.1960, 0.0100, 0.0028)).add(cage('rj45'), (-0.1780, 0.0100, 0.0028)).add(cage('usb'), (-0.1960, 0.0320, 0.0028)).add(cage('serial'), (-0.1740, 0.0310, 0.0028))
    extra.port('mgmt0', 'mgmt', (-0.1960, 0.0167, 0.0028)).port('mgmt1', 'mgmt', (-0.1780, 0.0167, 0.0028))
    extra.panel('perf_steel', (0.0200, 0.0520, 0.0003), (0.3200, 0.0250)).box('touch_wine', (-0.1860, 0.0520, 0.0012), (0.0440, 0.0250, 0.0012), bevel=0.0005, skip='back')
    extra.box('plastic_black', (0.2010, 0.0080, 0.0014), (0.0200, 0.0720, 0.0014), bevel=0.0005, skip='back').add(lamps(3, 6, 0.2010, 0.0200, 0.0050))
    banks = [dict(x=-0.1050, y=0.0100, kind='rj45', cols=6, rows=2, port='eth', group=6, name='10 Gb copper ports', pitch=(0.0162, 0.0150)),
             dict(x=0.0300, y=0.0120, kind='sfp', cols=10, rows=2, port='eth', group=5, name='25 Gb optical ports'),
             dict(x=0.1430, y=0.0120, kind='qsfp', cols=4, rows=2, port='eth', group=2, name='100 Gb ports', pitch=(0.0193, 0.0114))]
    box_switch(m, st, rear=False, banks=banks, face_mat='steel_graphite', asics=[(-0.1200, -0.120, 0.0800, 0.0900), (-0.0100, -0.120, 0.0800, 0.0900), (0.1000, -0.120, 0.0800, 0.0900), (-0.0600, -0.260, 0.0800, 0.0900)],
               supplies=2, fans=3, extra=extra, chip='Security processor', plug='c14', seed=122, fan_w=0.0820)


@builds('load-balancer-1u')
def load_balancer(m: Model):
    st = style('net') | dict(body='steel_black', perf='hex_black', touch='touch_green', hot='touch_green')
    extra = Geo().add(op_panel(st, 0.1100, 0.0340), (0.1500, 0.0040, 0.0020)).add(cage('rj45'), (-0.1960, 0.0060, 0.0028)).add(cage('rj45'), (-0.1960, 0.0230, 0.0028)).add(cage('usb'), (-0.1730, 0.0080, 0.0028))
    extra.port('mgmt0', 'mgmt', (-0.1960, 0.0127, 0.0028)).panel('hex_black', (0.0620, 0.0050, 0.0003), (0.0500, 0.0320))
    banks = [dict(x=-0.1100, y=0.0100, kind='sfp', cols=6, rows=2, port='eth', group=6, name='25 Gb ports'),
             dict(x=-0.0150, y=0.0100, kind='qsfp', cols=3, rows=2, port='eth', group=3, name='100 Gb ports')]
    box_switch(m, st, rear=False, banks=banks, face_mat='steel_black', asics=[(-0.0700, -0.130, 0.0800, 0.0900), (0.0600, -0.130, 0.0600, 0.0600)], supplies=2, fans=4, extra=extra,
               chip='Processor and encryption accelerator', chip_kind='processor', seed=123)


@builds('optical-1u')
def optical(m: Model):
    """Several client links in, one fibre pair out: each colour of light carries its own channel to the other site."""
    st = style('net') | dict(body='steel_zinc', perf='perf_steel', touch='touch_blue', hot='touch_blue')
    extra = Geo()
    for x, w in ((-0.1000, 0.1960), (0.0650, 0.1240)):
        extra.frame('steel_black', (x, 0.0040, 0.0016), (w, 0.0350, 0.0016), 0.0012)
    extra.box('steel_black', (0.1750, 0.0040, 0.0014), (0.0760, 0.0350, 0.0014), bevel=0.0005, skip='back')
    extra.add(cage('rj45'), (0.1960, 0.0070, 0.0042)).add(cage('rj45'), (0.1780, 0.0070, 0.0042)).add(cage('usb'), (0.1580, 0.0100, 0.0042)).port('mgmt0', 'mgmt', (0.1960, 0.0137, 0.0042))
    extra.add(lamps(6, 2, 0.1750, 0.0280, 0.0060))
    for k in range(8):  # one lamp a wavelength
        extra.panel(('pipe_red', 'touch_terracotta', 'cable_yellow', 'led_green', 'cable_aqua', 'led_blue', 'cable_blue', 'touch_wine')[k], (0.0650 + (k - 3.5) * 0.0120, 0.0330, 0.0004), (0.0080, 0.0026))
    banks = [dict(x=-0.1000, y=0.0100, kind='qsfp', cols=8, rows=2, port='eth', group=4, name='Client ports'),
             dict(x=0.0650, y=0.0120, kind='cxp', cols=4, rows=1, port='eth', group=2, optic='cable_yellow', name='Line ports to the other site', pitch=(0.0262, 0.0110))]
    box_switch(m, st, rear=False, banks=banks, face_mat='steel_zinc', asics=[(-0.0900, -0.130, 0.0900, 0.0900), (0.0650, -0.130, 0.0700, 0.0900)], supplies=2, fans=4, extra=extra,
               chip='Coherent optical engine', chip_kind='optics', seed=124)
