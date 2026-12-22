"""Servers: IBM Power, the management console, generic x86, blades and GPU systems."""
from __future__ import annotations

from geometry import Geo, Model, sharp_edges
from kit import (BODY_W, REAR_LIP, U, backplane, block_processor, board, builds, cage, carrier, dimm_bank, drive_cage, ears,
                 end_caps, fan, heatsink, inlet, lay_out, lid, mesh_bezel, op_panel, pcie_card, port_block, processor, psu,
                 rear_wall, regulator_bank, service_processor, sheet, spread, style, tray)


def filler(short, tall, st) -> Geo:
    """An empty bay cover, so that a half-filled machine looks like one."""
    g = Geo()
    g.box(st['carrier'], (0, 0, -0.0012), (short - 0.0006, tall, 0.012), bevel=0.0008, skip='back')
    g.panel(st['mesh'], (0, tall * 0.16, -0.0010), (short * 0.62, tall * 0.68))
    return g


def card_row(m: Model, st, kinds, xs, y, h, z, *, depth=0.165, first=0, names=None, total=None, explode=(0, 0.10, -0.16), cassette=False, group=1):
    """Adapters standing in the rear slots, left to right as given. Equal adapters share a mesh."""
    names = names or {'fc4': 'Fibre Channel adapter, 4 ports', 'fc2': 'Fibre Channel adapter, 2 ports', 'eth4': 'Ethernet adapter, 4 copper ports',
                      'eth2': 'Ethernet adapter, 2 optical ports', 'qsfp2': '100 Gb Ethernet adapter, 2 ports', 'sas2': 'SAS adapter',
                      'cxp2': 'Cable adapter for an expansion drawer', 'ficon2': 'FICON adapter', 'blank': 'Empty slot, covered'}
    made: dict = {}
    if group > 1:
        for i in range(0, len(kinds), group):
            g, chunk = Geo(), list(zip(kinds[i:i + group], xs[i:i + group]))
            for k, (kind, x) in enumerate(chunk):
                g.add(pcie_card(kind, st, h=h, depth=depth, cassette=cassette), (-(x - chunk[0][1]), 0, 0), prefix=f's{first + i + k}-')
            m.part(f'slots-{first + i}', 'adapter', f'PCIe adapters in slots {first + i} to {first + i + len(chunk) - 1}', g,
                   (chunk[0][1], y, z), explode, 180, ports='')
        return
    for k, (kind, x) in enumerate(zip(kinds, xs)):
        if kind not in made:
            made[kind] = pcie_card(kind, st, h=h, depth=depth, cassette=cassette)
        n = first + k
        m.part(f'slot-{n}', 'adapter', f'Slot {n}: {names[kind]}', made[kind], (x, y, z), explode, 180, ports=f's{n}-')


# ---------------------------------------------------------------- IBM Power, scale-out and midrange

@builds('power-scaleout-4u')
def power_scaleout_4u(m: Model):
    st, h, d = style('ibm'), m.h, m.d
    rear = -(d - REAR_LIP)
    m.part('chassis', 'chassis', 'Chassis', ears(st, h).add(tray(st, h, d)).add(power_rear(st, h, d)))
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.42, 0))

    front = end_caps(st, h)
    w = 0.436
    front.box('steel_black', (0, 0.0006, -0.0004), (w, 0.0055, 0.0195), bevel=0.0012)
    front.box('steel_black', (0, 0.0470, -0.0004), (w, 0.0050, 0.0195), bevel=0.0012)
    front.box('steel_black', (0, 0.0850, -0.0004), (w, 0.0050, 0.0195), bevel=0.0012)
    front.box('steel_black', (0, h - 0.0075, -0.0004), (w, 0.0070, 0.0195), bevel=0.0012)
    front.panel('hex_black', (0, 0.0520, -0.0040), (w, 0.033))
    for x in spread(4, w / 4, 0, 0):  # four lighter intake grilles along the bottom
        front.frame('steel_black', (x[0], 0.0061, -0.0008), (w / 4, 0.0409, 0.018), (0.006, 0.0025), back='perf_steel', outer=False)
    blank = filler(0.0156, 0.0760, st)
    for x in spread(8, 0.0172, 0.0915, 0):
        front.add(blank, x)
    for s in (-1, 1):
        front.box('steel_black', (s * 0.2130, 0.0900, -0.0010), (0.0080, 0.0795, 0.02), skip='back')
    m.part('front', 'chassis', 'Front bezel', front, explode=(0, 0, 0.42))
    m.part('panel', 'management', 'Operator panel', op_panel(st, 0.092, 0.030), (0.035, 0.0535, -0.0008), (0, 0, 0.36))

    m.part('drive-cage', 'backplane', 'NVMe drive cage and backplane',
           drive_cage(st, 0.418, 0.0795, 0.115, 0.0900, z=-0.0230).add(backplane(0.41, 0.10, 0.075), (0, 0, -0.1390)), inside=True)
    bays = [p for k, p in enumerate(spread(24, 0.0172, 0.0915, -0.0012)) if not 8 <= k < 16]
    lay_out(m, 'drive', 'drive', 'NVMe drive', 'NVMe drives', carrier(0.0156, 0.0760, 0.112, st), bays, explode=(0, 0, 0.24))
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', fan(0.0700, 0.0800, 0.052, st), spread(6, 0.0715, 0.012, -0.150), explode=(0, 0.17, 0.05), inside=True)

    m.part('board', 'backplane', 'System board', board(0.428, 0.515, seed=4, parts=34, keep_clear=[
        (0, 0, 0.43, 0.115), (0.105, -0.13, 0.13, 0.13), (-0.105, -0.13, 0.13, 0.13), (0, -0.14, 0.07, 0.11), (0.03, -0.31, 0.12, 0.22)]),
        (0, 0.004, -0.218), inside=True)
    st_mem = dict(h=0.098, length=0.098, kind='ddimm')
    bank = dimm_bank(11, 0.0178, st, **st_mem)
    m.part('memory-1', 'memory', 'Memory modules 1 to 11 of 32 (DDIMMs)', bank, (-0.105, 0.0062, -0.222), (0, 0.26, 0.02), inside=True)
    m.part('memory-2', 'memory', 'Memory modules 12 to 22 of 32 (DDIMMs)', bank, (0.105, 0.0062, -0.222), (0, 0.26, 0.02), inside=True)
    m.part('memory-3', 'memory', 'Memory modules 23 to 28 of 32 (DDIMMs)', dimm_bank(6, 0.0110, st, **st_mem), (0, 0.0062, -0.350), (0, 0.26, 0), inside=True)
    pair = Geo().add(dimm_bank(2, 0.0125, st, **st_mem), (-0.200, 0, 0)).add(dimm_bank(2, 0.0125, st, **st_mem), (0.200, 0, 0))
    m.part('memory-4', 'memory', 'Memory modules 29 to 32 of 32 (DDIMMs)', pair, (0, 0.0062, -0.350), (0, 0.26, 0), inside=True)
    lay_out(m, 'processor', 'processor', 'Processor module', '', processor(0.098, 0.112, 0.112, fins=26, pipes=5),
            [(-0.108, 0.0062, -0.345), (0.108, 0.0062, -0.345)], explode=(0, 0.17, 0), inside=True)
    power_io(m, st, 0.0085, 0.112, rear, 4)


SLOT = 0.0232  # spacing of the rear slots on scale-out and midrange Power servers


def power_slots(midrange=False):
    """Centres of the rear slots, and of the service processor card. Slots number from the left as seen from behind."""
    left, right = [0.2015 - SLOT * k for k in range(5)], [-0.0600 - SLOT * k for k in range(6)]
    if midrange:  # the service processor has the first position, supplies in the middle, slots either side
        return [0.2015 - SLOT * k for k in range(1, 6)], [-0.0850 - SLOT * k for k in range(6)], 0.2015, 0.0020
    return left, right, -0.0365, 0.0340


def power_io(m: Model, st, y, h, rear, supplies, depth=0.165, midrange=False):
    """The rear of a Power server: slots either side of stacked supplies, and the service processor."""
    left, right, sp, px = power_slots(midrange)
    if midrange:
        card_row(m, st, ['fc4', 'fc4', 'eth4', 'cxp2', 'fc4'], left, y, h, rear, depth=depth, first=1)
        card_row(m, st, ['fc4', 'eth4', 'fc4', 'eth2', 'cxp2', 'sas2'], right, y, h, rear, depth=depth, first=6)
    else:
        card_row(m, st, ['fc4', 'fc4', 'eth4', 'blank', 'cxp2'], left, y, h, rear, depth=depth)
        card_row(m, st, ['fc4', 'fc4', 'eth4', 'eth2', 'sas2'], right[1:], y, h, rear, depth=depth, first=7)
    m.part('service-processor', 'management', 'Service processor card, with the console ports', service_processor(st, h, depth + 0.02),
           (sp, y, rear), (0, 0.10, -0.16), 180, ports='hmc-')
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', psu(0.104, 0.0395, 0.235, st), [(px, 0.0045 + 0.0415 * k, -m.d) for k in range(supplies)],
            explode=(0, 0, -0.30), turn=180, ports=lambda n: f'psu{n}-')


def power_rear(st, h, d, midrange=False) -> Geo:
    slot_y, slot_h = 0.0085, 0.112 if h > 0.1 else 0.0745
    left, right, sp, px = power_slots(midrange)
    holes = [(x, slot_y, 0.0170, slot_h - 0.002) for x in [*left, sp, *right]]
    holes.append((px, 0.0045, 0.1035, 0.0415 * round((h - 0.006) / 0.0415) - 0.0025))
    z = -(d - REAR_LIP) + 0.0008
    g = rear_wall(Geo(), st['body'], z, h - 0.0020, holes)
    if not midrange:  # an unused position keeps its cover
        g.add(pcie_card('blank', st, h=slot_h), (right[0], slot_y, z - 0.0008), turn=180)
    if h > 0.1:
        for a, b in ((px + 0.056, 0.212), (-0.212, px - 0.056)):
            g.panel('perf_steel', ((a + b) / 2, slot_y + slot_h + 0.006, z - 0.0012), (b - a, h - slot_y - slot_h - 0.014), 'back')
    return g


@builds('power-scaleout-2u')
def power_scaleout_2u(m: Model):
    st, h, d = style('ibm'), m.h, m.d
    rear = -(d - REAR_LIP)
    m.part('chassis', 'chassis', 'Chassis', ears(st, h).add(tray(st, h, d)).add(power_rear(st, h, d)))
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.36, 0))
    front = end_caps(st, h)
    front.box('steel_black', (0, 0.0006, -0.0004), (0.436, 0.0045, 0.0195), bevel=0.0012)
    front.box('steel_black', (0, h - 0.0068, -0.0004), (0.436, 0.0062, 0.0195), bevel=0.0012)
    front.panel('hex_black', (0.1370, 0.0051, -0.0042), (0.162, h - 0.0119))
    front.box('steel_black', (0.0545, 0.0051, -0.0010), (0.0040, h - 0.0119, 0.02), skip='back')
    front.box('steel_black', (-0.2140, 0.0051, -0.0010), (0.0060, h - 0.0119, 0.02), skip='back')
    front.box('touch_blue', (0.0660, 0.018, -0.0014), (0.0045, 0.048, 0.006), bevel=0.001, skip='back')
    blank = filler(0.0156, 0.0750, st)
    for k in range(8, 16):
        front.add(blank, (-0.2015 + 0.0163 * k, 0.0056, 0))
    m.part('front', 'chassis', 'Front bezel', front, explode=(0, 0, 0.42))
    m.part('panel', 'management', 'Operator panel', op_panel(st, 0.090, 0.040), (0.148, 0.024, -0.0008), (0, 0, 0.36))
    m.part('drive-cage', 'backplane', 'NVMe drive cage and backplane',
           drive_cage(st, 0.268, 0.0785, 0.105, 0.0040, x=-0.0795, z=-0.0230).add(backplane(0.265, 0.072, 0.005, 16), (-0.0795, 0, -0.1300)), inside=True)
    lay_out(m, 'drive', 'drive', 'NVMe drive', 'NVMe drives', carrier(0.0156, 0.0750, 0.108, st),
            [(-0.2015 + 0.0163 * k, 0.0056, -0.0012) for k in range(8)], explode=(0, 0, 0.24))
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', fan(0.0680, 0.0700, 0.056, st), spread(6, 0.0705, 0.006, -0.155), explode=(0, 0.13, 0.05), inside=True)
    m.part('board', 'backplane', 'System board', board(0.428, 0.565, seed=9, parts=34, keep_clear=[
        (0, 0, 0.43, 0.125), (0.105, -0.13, 0.13, 0.13), (-0.105, -0.13, 0.13, 0.13), (0, -0.14, 0.07, 0.12), (0.03, -0.35, 0.12, 0.22)]),
        (0, 0.0035, -0.222), inside=True)
    mem = dict(h=0.056, length=0.108, kind='ddimm')
    bank = dimm_bank(11, 0.0178, st, **mem)
    m.part('memory-1', 'memory', 'Memory modules 1 to 11 of 32 (DDIMMs)', bank, (-0.105, 0.0057, -0.228), (0, 0.20, 0.02), inside=True)
    m.part('memory-2', 'memory', 'Memory modules 12 to 22 of 32 (DDIMMs)', bank, (0.105, 0.0057, -0.228), (0, 0.20, 0.02), inside=True)
    m.part('memory-3', 'memory', 'Memory modules 23 to 28 of 32 (DDIMMs)', dimm_bank(6, 0.0110, st, **mem), (0, 0.0057, -0.362), (0, 0.20, 0), inside=True)
    pair = Geo().add(dimm_bank(2, 0.0125, st, **mem), (-0.200, 0, 0)).add(dimm_bank(2, 0.0125, st, **mem), (0.200, 0, 0))
    m.part('memory-4', 'memory', 'Memory modules 29 to 32 of 32 (DDIMMs)', pair, (0, 0.0057, -0.362), (0, 0.20, 0), inside=True)
    lay_out(m, 'processor', 'processor', 'Processor module', '', processor(0.100, 0.064, 0.118, fins=30, pipes=5),
            [(-0.108, 0.0057, -0.358), (0.108, 0.0057, -0.358)], explode=(0, 0.13, 0), inside=True)
    power_io(m, st, 0.0085, 0.0745, rear, 2)


# ---------------------------------------------------------------- generic x86

def x86_rear_2u(m: Model, st, h, d, seed_ports=('fc2', 'eth2', 'fc2', 'eth2')):
    """Two risers with cards lying flat, a network mezzanine, management ports, one supply in each corner."""
    rear = -(d - REAR_LIP)
    names = {'fc2': 'Fibre Channel adapter, 2 ports', 'eth2': 'Ethernet adapter, 2 optical ports'}
    made: dict = {}
    for k, (kind, x, y) in enumerate(zip(seed_ports, (0.083, 0.083, -0.083, -0.083), (0.0300, 0.0535, 0.0300, 0.0535)), 1):
        if kind not in made:
            made[kind] = Geo().add(pcie_card(kind, st, h=0.110, depth=0.165), (0.055, 0.0093, 0), roll=90)
        m.part(f'slot-{k}', 'adapter', f'Slot {k}: {names[kind]}', made[kind], (x, y, rear), (0, 0.10, -0.18), 180, ports=f's{k}-')
    nic = port_block('sfp', 4, 1, port_kind='eth').box('pcb', (0, -0.002, -0.004), (0.074, 0.0016, 0.07)).box('chip', (0, -0.0004, -0.035), (0.02, 0.003, 0.02))
    m.part('nic', 'adapter', 'Network card, 4 ports', nic, (0.083, 0.0120, rear - 0.002), (0, 0.02, -0.16), 180, ports='lan-')
    io = Geo().add(cage('rj45'), (-0.034, 0, 0)).port('0', 'mgmt', (-0.034, 0.0067, 0))
    io.add(cage('usb'), (-0.012, 0.0005, 0)).add(cage('usb'), (-0.012, 0.0075, 0)).add(cage('video'), (0.012, 0.002, 0)).add(cage('serial'), (0.036, 0.002, 0))
    m.part('management', 'management', 'Remote management port and console connectors', io, (-0.083, 0.0095, rear - 0.002), (0, 0.02, -0.16), 180, ports='mgmt-')
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', psu(0.0735, 0.0400, 0.205, st),
            [(0.1795, 0.0040, -d), (-0.1795, 0.0040, -d)], explode=(0, 0, -0.28), turn=180, ports=lambda n: f'psu{n}-')


def x86_rear_wall_2u(st, h, d) -> Geo:
    z = -(d - REAR_LIP) + 0.0008
    holes = [(s * 0.1795, 0.0040, 0.0730, 0.0395) for s in (-1, 1)]
    holes += [(s * 0.083, y, 0.106, 0.0165) for s in (-1, 1) for y in (0.0312, 0.0547)]
    holes += [(0.083, 0.0112, 0.060, 0.0118), (-0.083, 0.0090, 0.094, 0.0145)]
    g = rear_wall(Geo(), st['body'], z, h - 0.0018, holes)
    for s in (-1, 1):
        g.panel(st['perf'], (s * 0.1795, 0.0490, z - 0.0012), (0.066, 0.032), 'back')
    g.panel(st['perf'], (0, 0.012, z - 0.0012), (0.030, 0.064), 'back')
    return g


def x86_inside_2u(m: Model, st, *, z=-0.150, dimms=32, fans=6, d=None):
    """Fan wall, two processors with memory on both sides."""
    d = d or m.d
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', fan(0.0660, 0.0700, 0.052, st), spread(fans, 0.0700, 0.0065, z), explode=(0, 0.13, 0.05), inside=True)
    bz = z - 0.070
    m.part('board', 'backplane', 'System board', board(0.428, d - REAR_LIP + bz - 0.006, seed=21, parts=30, keep_clear=[
        (0.109, -0.052, 0.21, 0.15), (-0.109, -0.052, 0.21, 0.15), (0.18, -0.33, 0.08, 0.25), (-0.18, -0.33, 0.08, 0.25)]), (0, 0.0035, bz), inside=True)
    per = dimms // 4
    lay_out(m, 'memory', 'memory', 'Memory bank', '', dimm_bank(per, 0.0074, st), [(x, 0.0057, bz - 0.062) for x in (-0.1875, -0.0315, 0.0315, 0.1875)],
            explode=(0, 0.20, 0), inside=True, tail=f', {per} DIMMs')
    lay_out(m, 'processor', 'processor', 'Processor', '', processor(0.082, 0.064, 0.108, fins=26, pipes=4),
            [(-0.1095, 0.0057, bz - 0.075), (0.1095, 0.0057, bz - 0.075)], explode=(0, 0.13, 0), inside=True)


@builds('x86-2u')
def x86_2u(m: Model):
    st, h, d = style('generic'), m.h, m.d
    m.part('chassis', 'chassis', 'Chassis', ears(st, h).add(tray(st, h, d)).add(x86_rear_wall_2u(st, h, d)))
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.36, 0))
    front = end_caps(st, h)
    for y, t in ((0.0006, 0.0050), (h - 0.0066, 0.0060)):
        front.box(st['bezel'], (0, y, -0.0004), (0.436, t, 0.020), bevel=0.0012)
    for s in (-1, 1):
        front.box(st['bezel'], (s * 0.2125, 0.0056, -0.0010), (0.0100, h - 0.0122, 0.02), skip='back')
    m.part('front', 'chassis', 'Front frame and controls', front, explode=(0, 0, 0.38))
    m.part('drive-cage', 'backplane', 'Drive cage and backplane',
           drive_cage(st, 0.418, 0.0760, 0.104, 0.0050, z=-0.0212).add(backplane(0.41, 0.070, 0.006), (0, 0, -0.1270)), inside=True)
    lay_out(m, 'drive', 'drive', 'Drive', 'Drives', carrier(0.0166, 0.0745, 0.104, st), spread(24, 0.01725, 0.0058, -0.0012), explode=(0, 0, 0.22))
    x86_inside_2u(m, st)
    x86_rear_2u(m, st, h, d)


@builds('power-midrange-4u')
def power_midrange(m: Model):
    """Four sockets in 4U: air passes a memory wall, two processors, a second memory wall, two more processors, then the slots."""
    st, h, d = style('ibm'), m.h, m.d
    rear = -(d - REAR_LIP)
    m.part('chassis', 'chassis', 'Chassis', ears(st, h).add(tray(st, h, d)).add(power_rear(st, h, d, midrange=True)))
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d, seam=0.16, vents=[(0.135, -0.790, 0.12, 0.05), (-0.135, -0.790, 0.12, 0.05)]), explode=(0, 0.44, 0))
    front = end_caps(st, h)
    for y, t in ((0.0006, 0.0055), (0.1265, 0.0050), (h - 0.0066, 0.0060)):
        front.box('steel_black', (0, y, -0.0004), (0.436, t, 0.0195), bevel=0.0012)
    front.panel('hex_black', (0, 0.0061, -0.0042), (0.434, 0.1204))
    for s in (-1, 1):
        front.box('steel_black', (s * 0.2145, 0.0061, -0.0010), (0.0050, h - 0.0127, 0.018), skip='back')
    front.box('steel_black', (-0.1300, 0.1315, -0.0012), (0.0040, 0.0389, 0.018), skip='back')
    m.part('front', 'chassis', 'Front bezel', front, explode=(0, 0, 0.50))
    m.part('panel', 'management', 'Operator panel', op_panel(st, 0.078, 0.034), (-0.1715, 0.1335, -0.0008), (0, 0, 0.44))
    m.part('drive-cage', 'backplane', 'NVMe drive cage and backplane',
           drive_cage(st, 0.342, 0.0385, 0.108, 0.1315, x=0.0420, z=-0.0220).add(backplane(0.34, 0.036, 0.133, 10), (0.042, 0, -0.1330)), inside=True)
    lay_out(m, 'drive', 'drive', 'NVMe drive', 'NVMe drives', carrier(0.0180, 0.0665, 0.108, st, flat=True),
            [(-0.0930 + 0.0675 * c, 0.1515 - 0.0190 * r, -0.0012) for r in range(2) for c in range(5)], explode=(0, 0, 0.26))
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', fan(0.1040, 0.1150, 0.060, st, seg=24), spread(4, 0.1065, 0.0070, -0.0300), explode=(0, 0, 0.30), inside=True)
    m.part('board', 'backplane', 'System board', board(0.428, 0.730, seed=5, parts=30, keep_clear=[
        (0, 0, 0.43, 0.52), (0, -0.5, 0.115, 0.23)]), (0, 0.0035, -0.152), inside=True)
    bank = dimm_bank(8, 0.0128, st, h=0.112, length=0.100, kind='ddimm')
    lay_out(m, 'memory', 'memory', 'Memory bank', '', bank, [(x[0], 0.0057, z) for z in (-0.168, -0.430) for x in spread(4, 0.1055, 0, 0)],
            explode=(0, 0.27, 0), inside=True, tail=', 8 DDIMMs')
    regs = Geo().add(regulator_bank(3, 0.0125, st, h=0.112), (0, 0, 0)).add(regulator_bank(2, 0.0125, st, h=0.112), (-0.196, 0, 0)).add(regulator_bank(2, 0.0125, st, h=0.112), (0.196, 0, 0))
    lay_out(m, 'regulators', 'psu', 'Voltage regulators, row', '', regs, [(0, 0.0057, -0.300), (0, 0.0057, -0.562)], explode=(0, 0.22, 0), inside=True)
    lay_out(m, 'processor', 'processor', 'Processor module', '', block_processor(0.104, 0.118, 0.104, mat='aluminium', top='steel_bright', bolts='copper'),
            [(s * 0.098, 0.0057, z) for z in (-0.292, -0.554) for s in (-1, 1)], explode=(0, 0.17, 0), inside=True)
    power_io(m, st, 0.0085, 0.112, rear, 4, midrange=True)


# ---------------------------------------------------------------- IBM Power, high end

NODE_REAR = 0.036  # room behind the nodes for the cables that join them


def highend_node_shell(st, d, seed=0) -> Geo:
    """Sheet metal of one 5U system node with everything that never comes out: decks, rear connectors, power inlets."""
    h, g = 5 * U - 0.0010, Geo()
    lip, z = NODE_REAR, -(d - NODE_REAR) + 0.0008
    g.add(ears(st, h)).add(tray(st, h, d, lip=lip, lid=0.0020))
    g.box('steel_galv', (0, 0.0762, -0.0060), (0.436, 0.0180, 0.0016), bevel=0.0005)                      # bar between fans and supplies
    g.box('steel_galv', (0, 0.0850, -0.020), (0.436, 0.0012, 0.840))                                      # deck carrying the system board
    for k, x in enumerate((-0.165, -0.055, 0.055, 0.165)):
        g.panel('label', (x, 0.0800, -0.0056), (0.020, 0.0090), fit=True)
    g.cylinder('led_green', (0, 0.0850, -0.0050), 0.0040, 0.0012, seg=12, caps='near')
    for s in (-1, 1):  # moulded handles at the foot of the node
        x = s * 0.2307
        g.box(st['cap'], (x, 0.0004, 0), (0.0200, 0.0500, 0.0176), bevel=0.0020)
        g.box(st['touch'], (x, 0.0400, -0.0002), (0.0204, 0.0024, 0.0170), skip='back')
    # rear: inter-node connectors along the top, adapters and drives in the middle, power and service links below
    slots = [s * (0.0560 + 0.0410 * k) for s in (1, -1) for k in range(4)]
    holes = [(x, 0.0880, 0.0385, 0.0860) for x in slots] + [(0, 0.0880, 0.0560, 0.0860)]
    rear_wall(g, 'steel_galv', z, h - 0.0020, holes)
    back = Geo()
    for k in range(8):
        x = (k - 3.5) * 0.0525
        back.frame('steel_black', (x, 0.1800, 0.0060), (0.0470, 0.0330, 0.0050), (0.0022, 0.0030), back='void')
        for j in range(3):
            back.panel('nickel', (x + (j - 1) * 0.0108, 0.1830, 0.0020), (0.0012, 0.0270))
    for s in (-1, 1):
        for k in range(2):
            back.box('steel_black', (s * (0.1865 - 0.0400 * k), 0.0220, 0.0030), (0.0370, 0.0400, 0.0030), skip='back')
            back.add(inlet('c20'), (s * (0.1865 - 0.0400 * k), 0.0300, 0.0056), prefix=f'ac{(1 if s < 0 else 3) + k}-')
        back.box('steel_black', (s * 0.0830, 0.0460, 0.0030), (0.0780, 0.0240, 0.0030), bevel=0.0008, skip='back')
        back.add(cage('cxp'), (s * 0.0640, 0.0525, 0.0060)).add(cage('cxp'), (s * 0.0980, 0.0525, 0.0060))
        back.box('perf_steel', (s * 0.0700, 0.0060, 0.0100), (0.1100, 0.0330, 0.0100), skip='back')
        back.box(st['touch'], (s * 0.1050, 0.0100, 0.0115), (0.0240, 0.0050, 0.0030), bevel=0.0006, skip='back')
        back.box(st['touch'], (s * 0.1660, 0.0120, 0.0040), (0.0300, 0.0050, 0.0030), bevel=0.0006, skip='back')
    return g.add(back, (0, 0, z), turn=180)


def highend_fan(st, seg) -> Geo:
    g = fan(0.0840, 0.1000, 0.075, st, seg=seg, frame='steel_galv', tab=False, lite=seg < 14)
    g.box(st['touch'], (0.018, -0.0070, 0.0), (0.030, 0.0050, 0.016), bevel=0.0008)
    g.box('steel_galv', (0, -0.0090, -0.002), (0.0840, 0.0090, 0.010), skip='back')
    g.cylinder('gold', (0, 0.0500, -0.0030), 0.0055, 0.002, seg=10, caps='near')
    return g


def highend_psu(st) -> Geo:
    """Supply at the front of the node, fed by a cord from the inlet at the rear."""
    w, h = 0.0860, 0.0680
    g = Geo()
    g.box('steel_galv', (0, 0, -0.024), (w, h, 0.330), skip='front')
    g.panel('hex_black', (0, 0, -0.024), (w, h))
    g.frame('steel_galv', (0, 0, -0.0235), (w, h, 0.0004), 0.0022)
    for s in (-1, 1):  # looped plastic handles either side of the plug
        g.box('plastic_dark', (s * 0.0270, 0.0060, -0.010), (0.0055, 0.0460, 0.0140), bevel=0.0012, skip='back')
    g.box('rubber', (0, 0.0080, -0.003), (0.0240, 0.0280, 0.0210), bevel=0.0020)
    g.tube('cable_black', [(0, 0.030, -0.012), (0, 0.0610, -0.012), (0.012, 0.0660, -0.018), (0.034, 0.0660, -0.022)], 0.0045, 5, bend=2)
    g.panel('led_green', (-0.034, 0.0600, -0.0232), (0.003, 0.002))
    return g


@builds('power-highend-1', nodes=1)
@builds('power-highend-2', nodes=2)
@builds('power-highend-4', nodes=4)
def power_highend(m: Model, nodes: int):
    with sharp_edges(nodes == 4):
        _power_highend(m, nodes)


def _power_highend(m: Model, nodes: int):
    st, d = style('ibm'), m.d
    fine = {1: 0, 2: 1, 4: 2}[nodes]  # fewer, larger groups as nodes multiply
    seg = (24, 16, 9)[fine]
    rear = -(d - NODE_REAR)
    system_control_unit(m, st, d, whole=fine < 2)

    shell, top = highend_node_shell(st, d), lid(st, 5 * U - 0.0010, d, z0=-0.0775, lip=NODE_REAR, seam=0.62)
    top.panel(st['body'], (0, 5 * U - 0.0170, -0.0780), (0.4280, 0.0140))  # closes the step down to the fans
    one_fan, one_psu = highend_fan(st, seg), highend_psu(st)
    memory = dimm_bank(16 if fine < 2 else 32, 0.0066, st, h=0.104, length=0.138, kind='ddimm', lite=fine)
    chip = block_processor(0.096, 0.096, 0.115, lite=fine)
    regs = regulator_bank(14, 0.0290, st, h=0.112, d=0.085, lite=fine)
    main = board(0.428, 0.760, seed=8, parts=(24, 14, 0)[fine], keep_clear=[(0, 0, 0.43, 0.42), (0, -0.6, 0.43, 0.16)])
    looms = Geo()
    for k in range(8):  # cables from the processor modules to the connectors at the rear
        x0, x1 = (k - 3.5) * 0.0490, (k - 3.5) * 0.0525
        for j in ((-1, 1) if fine < 2 else (0,)):
            looms.tube('cable_yellow', [(x0 + j * 0.006, 0.150, -0.505), (x0 + j * 0.008, 0.172, -0.560), (x1 + j * 0.007, 0.190, -0.700), (x1 + j * 0.007, 0.196, rear + 0.014)],
                       0.0045 if fine < 2 else 0.0065, 5 - fine, bend=2 if fine == 0 else 1)
        looms.box('nickel', (x1, 0.182, rear + 0.044), (0.044, 0.029, 0.042), bevel=0.001)
    one_board = Geo().add(main, (0, 0.0862, -0.095)).add(regs, (0, 0.0884, -0.105)).add(looms)
    drives = Geo()
    for k in range(4):
        drives.add(carrier(0.0130, 0.0800, 0.100, st), (-0.0205 + 0.01367 * k, 0, 0))
    drives.box('steel_galv', (0, 0.0815, 0), (0.0550, 0.0030, 0.100))
    kinds = ['fc4', 'cxp2', 'eth4', 'fc4', 'fc4', 'cxp2', 'eth4', 'fc4']
    xs = [0.0560 + 0.0410 * k for k in (3, 2, 1, 0)] + [-0.0560 - 0.0410 * k for k in range(4)]

    def cassette(kind):
        g = Geo().add(pcie_card(kind, st, h=0.0820, depth=0.150, cassette=True, lite=fine), (-0.0085, 0.0015, 0))
        g.box('perf_steel', (0.0100, 0.0015, 0.0002), (0.0170, 0.0820, 0.150), skip='left back')
        return g
    made = {k: cassette(k) for k in dict.fromkeys(kinds)}

    for n in range(nodes):
        y, who, p = 2 * U + 5 * U * n, f'Node {n + 1}: ', f'node{n + 1}-'
        if nodes == 1:
            who, p = '', ''
        lift = 0.10 + 0.46 * n
        def up(v, z=0.0): return (0, lift + v, z)
        def name(text): return who + (text if who else text[0].upper() + text[1:])
        m.part(p + 'chassis', 'chassis', name('chassis'), shell, (0, y, 0), up(0), ports=p)
        m.part(p + 'cover', 'chassis', name('top cover'), top, (0, y, 0), up(0.24 if nodes > 1 else 0.40))
        fans = spread(5, 0.0862, y + 0.1100, -0.0020)
        supplies = spread(4, 0.0905, y + 0.0030, 0.0)
        kw = dict(group=1 if fine < 2 else 5)
        lay_out(m, p + 'fan', 'fan', name('fan'), name('fans'), one_fan, fans, explode=up(0, 0.24), **kw)
        lay_out(m, p + 'psu', 'psu', name('power supply'), name('power supplies'), one_psu, supplies, explode=up(0, 0.42), group=1 if fine < 2 else 4)
        if fine < 2:
            m.part(p + 'board', 'backplane', name('system board'), main, (0, y + 0.0862, -0.095), up(0), inside=True)
            m.part(p + 'regulators', 'psu', name('voltage regulators'), regs, (0, y + 0.0884, -0.105), up(0.14), inside=True)
        else:
            m.part(p + 'board', 'backplane', name('system board, voltage regulators and processor cables'), one_board, (0, y, 0), up(0), inside=True)
        lay_out(m, p + 'memory', 'memory', name('memory bank'), '', memory, spread(4 if fine < 2 else 2, 0.1060 if fine < 2 else 0.212, y + 0.0884, -0.212),
                explode=up(0.17), inside=True, tail=', 16 DDIMMs' if fine < 2 else ', 32 DDIMMs')
        lay_out(m, p + 'processor', 'processor', name('processor module'), '', chip, spread(4, 0.1040, y + 0.0884, -0.385), explode=up(0.12), inside=True)
        if fine < 2:
            m.part(p + 'looms', 'other', name('processor cables to the rear connectors'), looms, (0, y, 0), up(0.10, -0.03), inside=True)
        slot_group = (1, 4, 8)[fine]
        for k in range(0, 8, slot_group):
            if slot_group == 1:
                label = {'fc4': 'Fibre Channel adapter, 4 ports', 'eth4': 'Ethernet adapter, 4 copper ports', 'cxp2': 'Cable adapter for an expansion drawer'}[kinds[k]]
                m.part(f'{p}slot-{k + 1}', 'adapter', f'Slot {k + 1}: {label}', made[kinds[k]], (xs[k], y + 0.0880, rear), up(0, -0.22), 180, ports=f'{p}s{k + 1}-')
            else:
                g = Geo()
                for i in range(k, k + slot_group):
                    g.add(made[kinds[i]], (-xs[i], 0, 0), prefix=f's{i + 1}-')
                m.part(f'{p}slots-{k + 1}', 'adapter', name(f'PCIe adapters, slots {k + 1} to {k + slot_group}'), g, (0, y + 0.0880, rear), up(0, -0.22), 180, ports=p)
        m.part(p + 'drives', 'drive', name('four internal NVMe drives'), drives, (0, y + 0.0885, rear), up(0, -0.18), 180)

    if nodes == 1:  # the arms that carry cables clear of the adapters when the node is pulled out
        g = Geo()
        for s in (-1, 1):
            g.box('steel_bright', (s * 0.2130, 2 * U + 0.066, rear), (0.0120, 0.0100, NODE_REAR), bevel=0.001, skip='front')
            g.box('steel_bright', (s * 0.2130, 2 * U + 0.066, -(d - 0.0100)), (0.0120, 0.0500, 0.0100), bevel=0.001)
        m.part('cable-arms', 'chassis', 'Cable support arms', g, explode=(0, 0.10, -0.10))
    if nodes > 1:  # every node is wired to every other, so memory anywhere is one hop away
        g = Geo()
        pairs = [(a, b) for a in range(nodes) for b in range(a + 1, nodes)]
        for i, (a, b) in enumerate(pairs):
            for s in (-1, 1):
                for j in range(2 if nodes == 2 else 1):
                    x = s * (0.0262 + 0.0525 * ((i + j * 2) % 4)) + 0.011 * (i % 3 - 1)
                    ya, yb = 2 * U + 5 * U * a + 0.196, 2 * U + 5 * U * b + 0.196
                    out = -(d - 0.0052 - 0.004 * (i % 2))
                    g.box('plastic_black', (x, ya - 0.008, rear - 0.004), (0.010, 0.016, 0.012)).box('plastic_black', (x, yb - 0.008, rear - 0.004), (0.010, 0.016, 0.012))
                    g.tube('cable_black', [(x, ya, rear - 0.012), (x, ya, out), (x, yb, out), (x, yb, rear - 0.012)], 0.0050, 6 if nodes == 2 else 4, bend=2)
        m.part('smp-cables', 'other', 'Cables joining the nodes into one server', g, explode=(0, 0.10 + 0.23 * (nodes - 1), -0.50))


def system_control_unit(m: Model, st, d, whole=True):
    """2U drawer under the nodes: operator panel, clocks, and two service processors so that one can fail."""
    h = 2 * U - 0.0010
    lip, rear = NODE_REAR, -(d - NODE_REAR)
    holes = [(s * 0.062, 0.0060, 0.1000, 0.0300) for s in (-1, 1)]
    case = ears(st, h).add(tray(st, h, d, lip=lip)).add(lid(st, h, d, lip=lip, latch=False))
    rear_wall(case, 'steel_galv', rear + 0.0008, h - 0.0020, holes)
    for s in (-1, 1):
        case.box(st['cap'], (s * 0.2307, 0.0004, 0), (0.0200, 0.0500, 0.0176), bevel=0.0020)
        case.box(st['touch'], (s * 0.2307, 0.0400, -0.0002), (0.0204, 0.0024, 0.0170), skip='back')
        for k in range(4):
            case.add(cage('sas'), (s * (0.165 + 0.017 * (k % 2)), 0.0080 + 0.016 * (k // 2), rear + 0.0008 - 0.0030), turn=180)
        case.add(cage('cxp'), (s * 0.030, 0.0580, rear + 0.0008 - 0.0030), turn=180)
    sheet(case, 'steel_galv', (0, 0.0012, -0.0200), (0.436, h - 0.0034), [(-0.125, 0.004, 0.166, 0.078), *[(0.008 + 0.064 * k, 0.006, 0.060, 0.074) for k in range(3)]])
    case.box('steel_black', (0.1900, 0.0100, -0.0140), (0.0460, 0.0560, 0.0060), bevel=0.001)
    for k in range(2):
        case.add(cage('usb'), (0.182 + 0.017 * k, 0.0300, -0.0110))
    m.part('control', 'management', 'System control unit chassis', case)
    m.part('control-panel', 'management', 'Operator panel', op_panel(st, 0.1620, 0.0740), (-0.1250, 0.0060, -0.0060), (0, 0, 0.26))
    card = Geo()
    card.box('steel_bright', (0, 0, 0), (0.0980, 0.0280, 0.0012))
    card.add(cage('rj45'), (-0.0350, 0.0070, 0.0030)).add(cage('rj45'), (-0.0180, 0.0070, 0.0030)).add(cage('usb'), (0.0010, 0.0100, 0.0030))
    card.port('1', 'mgmt', (-0.0350, 0.0137, 0.003)).port('2', 'mgmt', (-0.0180, 0.0137, 0.003))
    card.box('perf_steel', (0.0290, 0.0050, 0.0010), (0.0340, 0.0180, 0.001), skip='back')
    card.box(st['touch'], (0.0290, 0.0238, 0.0060), (0.0300, 0.0036, 0.0060), bevel=0.0006, skip='back')
    card.add(board(0.0940, 0.260, seed=3, parts=8), (0, 0.0020, -0.0012))
    card.add(heatsink(0.036, 0.016, 0.040, 9), (0.01, 0.0042, -0.09))
    lay_out(m, 'service-processor', 'management', 'Service processor', '', card, [(0.062, 0.0070, rear), (-0.062, 0.0070, rear)], explode=(0, 0, -0.34), turn=180, ports=lambda n: f'hmc{n}-')
    if whole:
        lay_out(m, 'control-fan', 'fan', 'Control unit fan', 'Control unit fans', fan(0.0590, 0.0730, 0.050, st, seg=16, frame='steel_galv', tab=False), [(0.008 + 0.064 * k, 0.0065, -0.0120) for k in range(3)], explode=(0, 0, 0.20))
    else:
        g = Geo()
        for k in range(3):
            g.add(fan(0.0590, 0.0730, 0.050, st, seg=9, frame='steel_galv', tab=False, lite=True), (0.064 * k, 0, 0))
        m.part('control-fans', 'fan', 'Control unit fans', g, (0.008, 0.0065, -0.0120), (0, 0, 0.20))


@builds('power-halfwide-2u')
def power_halfwide(m: Model):
    """A half-width server in the left bay of a 19 inch shelf that can hold two."""
    st, h, d = style('ibm'), m.h, m.d
    bx, bw, uy, uh = -0.1085, 0.2130, 0.0032, h - 0.0062   # the server's centre, width, floor and height
    rear = -(d - REAR_LIP)
    shelf = ears(st, h).add(tray(st, h, d, rail=True))
    shelf.box('steel_galv', (0, 0.0012, -0.020), (0.0016, h - 0.0036, d - 0.034))
    shelf.box('steel_black', (0, h - 0.0050, -0.002), (0.436, 0.0046, 0.018), bevel=0.001)
    for s in (-1, 1):
        shelf.box(st['cap'], (s * 0.2307, 0.0004, 0), (0.0212, h - 0.0008, 0.0176), bevel=0.0018)
    shelf.box('steel_galv', (0.1088, 0.0014, rear + 0.0020), (0.2130, h - 0.0060, 0.0012))  # filler that keeps cooling air from passing through the empty bay
    shelf.panel('perf_steel', (0.1088, 0.0140, rear + 0.0004), (0.1700, h - 0.0310), 'back')
    m.part('shelf', 'chassis', 'Rack shelf for two half-width servers', shelf)
    m.part('shelf-cover', 'chassis', 'Shelf top cover', lid(st, h, d, seam=0.5, latch=False), explode=(0, 0.42, 0))
    blank = Geo().box('steel_black', (0.1085, uy, -0.0040), (bw - 0.002, uh - 0.004, 0.012), bevel=0.0015)
    blank.panel('hex_black', (0.1085, uy + 0.010, -0.0038), (bw - 0.030, uh - 0.024))
    m.part('blank', 'chassis', 'Empty bay, room for a second server', blank, explode=(0, 0, 0.18))

    st_tray, z0 = Geo(), -0.016
    st_tray.box('steel_galv', (bx, uy, z0), (bw, 0.0010, d + z0 - REAR_LIP))
    for s in (-1, 1):
        st_tray.box('steel_galv', (bx + s * (bw / 2 - 0.0005), uy + 0.001, z0), (0.0010, uh - 0.006, d + z0 - REAR_LIP), skip='under')
    slots = [bx - 0.0170 - 0.0235 * k for k in range(4)]
    psus = [bx + 0.0780, bx + 0.0270]
    holes = [(x - bx, 0.0040, 0.0170, 0.0700) for x in slots] + [(x - bx, 0.0010, 0.0480, 0.0780) for x in psus]
    st_tray.add(rear_wall(Geo(), 'steel_galv', 0, uh - 0.006, holes, w=bw), (bx, uy, rear + 0.0008))
    m.part('chassis', 'chassis', 'Server chassis', st_tray, explode=(0, 0.06, 0.10))
    front = Geo()
    front.box('steel_black', (bx, uy, -0.0004), (bw, 0.0040, 0.0155), bevel=0.001).box('steel_black', (bx, uy + uh - 0.0092, -0.0004), (bw, 0.0040, 0.0155), bevel=0.001)
    front.box('steel_black', (bx + 0.0250, uy + 0.004, -0.0006), (0.0040, uh - 0.0132, 0.015), skip='back')
    for s in (-1, 1):
        front.box('steel_black', (bx + s * (bw / 2 - 0.0020), uy + 0.004, -0.0006), (0.0040, uh - 0.0132, 0.015), skip='back')
    front.panel('hex_black', (bx - 0.0400, uy + 0.004, -0.0050), (0.1290, uh - 0.0132))
    front.box('plastic_black', (bx - 0.040, uy + 0.0060, -0.0008), (0.0780, 0.0130, 0.010), bevel=0.001, skip='back')
    front.panel('lcd', (bx - 0.055, uy + 0.0085, -0.0006), (0.032, 0.008))
    for k, c in enumerate(('led_green', 'led_blue', 'led_amber')):
        front.panel(c, (bx - 0.020 + 0.008 * k, uy + 0.011, -0.0006), (0.003, 0.002))
    m.part('front', 'chassis', 'Front bezel and operator panel', front, explode=(0, 0.06, 0.48))
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', fan(0.0620, 0.0760, 0.050, st), [(bx - 0.0720, uy + 0.0012, -0.020), (bx - 0.0080, uy + 0.0012, -0.020)], explode=(0, 0.06, 0.30), inside=True)
    lay_out(m, 'drive', 'drive', 'NVMe drive', 'NVMe drives', carrier(0.0168, 0.0710, 0.100, st, flat=True),
            [(bx + 0.0658, uy + 0.0056 + 0.0180 * (3 - k), -0.0012) for k in range(4)], explode=(0, 0.06, 0.32))
    m.part('backplane', 'backplane', 'Drive backplane', Geo().box('pcb', (bx + 0.065, uy + 0.003, -0.106), (0.074, 0.070, 0.002)), explode=(0, 0.06, 0.10), inside=True)
    m.part('board', 'backplane', 'System board', board(bw - 0.008, 0.440, seed=6, parts=22, keep_clear=[(0.040, -0.05, 0.12, 0.13), (-0.065, -0.05, 0.05, 0.14), (0.055, -0.24, 0.10, 0.20)]),
           (bx, uy + 0.003, -0.128), (0, 0.06, 0.10), inside=True)
    m.part('processor', 'processor', 'Processor module', processor(0.098, 0.062, 0.110, fins=28, pipes=5), (bx + 0.040, uy + 0.0052, -0.190), (0, 0.20, 0.10), inside=True)
    m.part('memory', 'memory', 'Memory modules, 4 DDIMMs', dimm_bank(4, 0.0115, st, h=0.055, length=0.120, kind='ddimm'), (bx - 0.065, uy + 0.0052, -0.190), (0, 0.24, 0.10), inside=True)
    card_row(m, st, ['fc4', 'eth4', 'blank', 'fc2'], slots, uy + 0.0040, 0.0720, rear, depth=0.150, explode=(0, 0.12, -0.12))
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', psu(0.0480, 0.0785, 0.200, st, upright=True), [(x, uy + 0.0010, -d) for x in psus],
            explode=(0, 0.06, -0.22), turn=180, ports=lambda n: f'psu{n}-')


# ---------------------------------------------------------------- one rack unit

def small_server(m: Model, st, *, sockets=2, front='sff', fans=8, cards=('fc2', 'eth2')):
    """A 1U server: a row of small fans, one or two processors, cards lying flat over the supplies."""
    h, d = m.h, m.d
    rear = -(d - REAR_LIP)
    case = ears(st, h).add(tray(st, h, d))
    holes = [(s * 0.1865, 0.0024, 0.0540, 0.0395) for s in (-1, 1)] + [(s * 0.0930, 0.0225, 0.106, 0.0155) for s in (-1, 1)] + [(0, 0.0050, 0.0700, 0.0140), (0.0930, 0.0050, 0.0600, 0.0118)]
    rear_wall(case, st['body'], rear + 0.0008, h - 0.0020, holes)
    case.panel(st['perf'], (0, 0.0230, rear - 0.0004), (0.070, 0.014), 'back')
    case.panel(st['perf'], (-0.0930, 0.0050, rear - 0.0004), (0.095, 0.012), 'back')
    m.part('chassis', 'chassis', 'Chassis', case)
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.32, 0))
    trim = end_caps(st, h)
    trim.box(st['bezel'], (0, 0.0006, -0.0004), (0.436, 0.0034, 0.0195), bevel=0.0010).box(st['bezel'], (0, h - 0.0040, -0.0004), (0.436, 0.0034, 0.0195), bevel=0.0010)
    drive_y = 0.0044
    if front == 'sff':
        for x in (-0.2130, 0.1700, 0.2130):
            trim.box(st['bezel'], (x, drive_y - 0.0004, -0.0008), (0.0060, h - 0.0084, 0.018), skip='back')
        trim.panel(st['mesh'], (0.1915, drive_y, -0.0040), (0.038, h - 0.0090))
        trim.add(cage('usb'), (0.1915, 0.0190, -0.0010))
        lay_out(m, 'drive', 'drive', 'Drive', 'Drives', carrier(0.0168, 0.0740, 0.104, st, flat=True),
                [(-0.1715 + 0.0755 * c, drive_y + 0.0001 + 0.0175 * (1 - r), -0.0012) for r in range(2) for c in range(5)], explode=(0, 0, 0.22))
    else:
        for k in range(5):
            trim.box(st['bezel'], (-0.2140 + 0.1070 * k, drive_y - 0.0004, -0.0008), (0.0030, h - 0.0084, 0.018), skip='back')
        lay_out(m, 'drive', 'drive', 'Drive', 'Drives', carrier(0.0340, 0.1030, 0.140, st, flat=True), [(-0.1605 + 0.1070 * c, drive_y + 0.0002, -0.0012) for c in range(front)], explode=(0, 0, 0.24))
        for k in range(front, 4):
            trim.panel(st['mesh'], (-0.1605 + 0.1070 * k, drive_y, -0.0030), (0.104, h - 0.0090))
    m.part('front', 'chassis', 'Front frame and controls', trim, explode=(0, 0, 0.38))
    dz = 0.128 if front == 'sff' else 0.165
    m.part('backplane', 'backplane', 'Drive backplane', backplane(0.41, h - 0.012, 0.004, 10), (0, 0, -dz), inside=True)
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', fan(0.0390, 0.0330, 0.050, st, seg=14), spread(fans, 0.4200 / fans, 0.0030, -dz - 0.020), explode=(0, 0.11, 0.04), inside=True)
    bz = -dz - 0.080
    xs = [-0.1095, 0.1095] if sockets == 2 else [-0.0500]
    clear = [(x, -0.040, 0.21, 0.16) for x in xs]
    m.part('board', 'backplane', 'System board', board(0.426, d - REAR_LIP + bz - 0.006, seed=13, parts=24, keep_clear=clear + [(0.187, -0.30, 0.07, 0.3), (-0.187, -0.30, 0.07, 0.3)]), (0, 0.0020, bz), inside=True)
    lay_out(m, 'memory', 'memory', 'Memory bank', '', dimm_bank(8, 0.0074, st, h=0.0315), [(x + s * 0.0780, 0.0047, bz - 0.050) for x in xs for s in (-1, 1)],
            explode=(0, 0.17, 0), inside=True, tail=', 8 DIMMs')
    lay_out(m, 'processor', 'processor', 'Processor', '', processor(0.080, 0.0320, 0.108, fins=26, pipes=3), [(x, 0.0047, bz - 0.063) for x in xs], explode=(0, 0.10, 0), inside=True)
    names = {'fc2': 'Fibre Channel adapter, 2 ports', 'eth2': 'Ethernet adapter, 2 optical ports', 'eth4': 'Ethernet adapter, 4 copper ports', 'blank': 'Empty slot, covered'}
    for k, (kind, x) in enumerate(zip(cards, (0.0930, -0.0930)), 1):
        card = Geo().add(pcie_card(kind, st, h=0.108, depth=0.165, lite=1), (0.054, 0.0093, 0), roll=90)
        m.part(f'slot-{k}', 'adapter', f'Slot {k}: {names[kind]}', card, (x, 0.0210, rear), (0, 0.08, -0.16), 180, ports=f's{k}-')
    m.part('nic', 'adapter', 'Built-in network ports', port_block('rj45', 4, 1, port_kind='eth', pitch=(0.0148, 0.0134)), (0.0930, 0.0050, rear - 0.002), (0, 0.02, -0.14), 180, ports='lan-')
    io = Geo().add(cage('rj45'), (-0.024, 0, 0)).port('0', 'mgmt', (-0.024, 0.0067, 0)).add(cage('usb'), (-0.004, 0.0005, 0)).add(cage('usb'), (-0.004, 0.0072, 0)).add(cage('video'), (0.018, 0.002, 0))
    m.part('management', 'management', 'Remote management port and console connectors', io, (0, 0.0055, rear - 0.002), (0, 0.02, -0.14), 180, ports='mgmt-')
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', psu(0.0540, 0.0395, 0.200, st, fan_face=False), [(0.1865, 0.0024, -d), (-0.1865, 0.0024, -d)],
            explode=(0, 0, -0.26), turn=180, ports=lambda n: f'psu{n}-')


@builds('x86-1u')
def x86_1u(m: Model):
    small_server(m, style('generic'))


@builds('hmc-1u')
def hmc(m: Model):
    small_server(m, style('ibm'), sockets=1, front=2, fans=6, cards=('blank', 'eth4'))


# ---------------------------------------------------------------- larger x86

@builds('x86-4u')
def x86_4u(m: Model):
    """Four processors in two ranks, each with memory on both sides, behind a wall of large fans."""
    st, h, d = style('generic'), m.h, m.d
    rear = -(d - REAR_LIP)
    slots = [0.1925 - 0.0350 * k for k in range(12)]
    psus = spread(4, 0.1070, 0.0040, -d)[::-1]
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0008, h - 0.0020, [(x, 0.0520, 0.0170, 0.1080) for x in slots] + [(p[0], 0.0040, 0.0735, 0.0395) for p in psus])
    for x in slots[:-1]:
        case.panel(st['perf'], (x - 0.0175, 0.0520, rear - 0.0004), (0.0100, 0.1080), 'back')
    console = Geo().add(cage('rj45')).port('0', 'mgmt', (0, 0.0067, 0))
    case.add(console, (0.2125, 0.0060, rear - 0.0022), turn=180, prefix='mgmt-')
    m.part('chassis', 'chassis', 'Chassis', case, ports='')
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.46, 0))
    trim = end_caps(st, h)
    for y, t in ((0.0006, 0.0050), (0.0800, 0.0060), (h - 0.0066, 0.0060)):
        trim.box(st['bezel'], (0, y, -0.0004), (0.436, t, 0.0195), bevel=0.0012)
    for s in (-1, 1):
        trim.box(st['bezel'], (s * 0.2125, 0.0056, -0.0010), (0.0100, h - 0.0122, 0.018), skip='back')
    trim.panel(st['mesh'], (0.0350, 0.0860, -0.0045), (0.345, h - 0.0926))
    trim.box(st['bezel'], (-0.1400, 0.0860, -0.0010), (0.0050, h - 0.0926, 0.018), skip='back')
    m.part('front', 'chassis', 'Front bezel', trim, explode=(0, 0, 0.44))
    m.part('panel', 'management', 'Operator panel', op_panel(st, 0.0620, 0.0760), (-0.1750, 0.0900, -0.0008), (0, 0, 0.36))
    m.part('drive-cage', 'backplane', 'Drive cage and backplane', drive_cage(st, 0.418, 0.0745, 0.104, 0.0052, z=-0.0212).add(backplane(0.41, 0.070, 0.006), (0, 0, -0.1270)), inside=True)
    lay_out(m, 'drive', 'drive', 'Drives', 'Drives', carrier(0.0166, 0.0738, 0.104, st), spread(24, 0.01725, 0.0058, -0.0012), group=4, explode=(0, 0, 0.22))
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', fan(0.1040, 0.0800, 0.056, st, seg=20), [(x[0], y, -0.150) for y in (0.0060, 0.0905) for x in spread(4, 0.1055, 0, 0)], explode=(0, 0.20, 0.05), inside=True)
    m.part('board', 'backplane', 'System board', board(0.428, 0.555, seed=17, parts=26, keep_clear=[(0, 0, 0.43, 0.36), (0, -0.38, 0.43, 0.20)]), (0, 0.0480, -0.222), inside=True)
    m.part('power-board', 'backplane', 'Power distribution board', board(0.420, 0.330, seed=2, parts=20, mat='pcb_dark'), (0, 0.0035, -0.222), inside=True)
    bank = dimm_bank(8, 0.0074, st, h=0.034)
    lay_out(m, 'memory', 'memory', 'Memory bank', '', bank, [(x, 0.0502, z) for z in (-0.232, -0.402) for x in (-0.1875, -0.0315, 0.0315, 0.1875)], explode=(0, 0.28, 0), inside=True, tail=', 8 DIMMs')
    lay_out(m, 'processor', 'processor', 'Processor', '', processor(0.082, 0.108, 0.112, fins=26, pipes=5), [(x, 0.0502, z) for z in (-0.242, -0.412) for x in (-0.1095, 0.1095)], explode=(0, 0.18, 0), inside=True)
    kinds = ['fc4', 'eth2', 'fc4', 'eth4', 'blank', 'fc2', 'blank', 'eth2', 'fc4', 'blank', 'fc4', 'eth4']
    card_row(m, st, kinds, slots, 0.0510, 0.110, rear, depth=0.170, first=1)
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', psu(0.0735, 0.0400, 0.230, st), psus, explode=(0, 0, -0.30), turn=180, ports=lambda n: f'psu{n}-')


@builds('blade-chassis-7u')
def blade_chassis(m: Model):
    """Eight upright compute sleds in front; behind the midplane, two fabric modules above four large fans."""
    st, h, d = style('generic'), m.h, m.d
    rear = -(d - REAR_LIP)
    case = ears(st, h).add(tray(st, h, d))
    fans = spread(4, 0.1075, 0.0900, rear)[::-1]
    fabrics = [(0, 0.2030, rear), (0, 0.2560, rear)]
    lower = [(0.1080, 0.0440, rear), (-0.1080, 0.0440, rear)]
    inlets = spread(6, 0.0700, 0.0060, rear)[::-1]
    rear_wall(case, st['body'], rear + 0.0008, h - 0.0020, [(p[0], p[1], 0.1040, 0.1080) for p in fans] + [(0, p[1], 0.4200, 0.0480) for p in fabrics] + [(p[0], p[1], 0.2040, 0.0400) for p in lower])
    for k, p in enumerate(inlets, 1):
        case.box('steel_black', (p[0], 0.0030, rear - 0.0002), (0.0420, 0.0340, 0.0016))
        case.add(inlet('c20'), (p[0], 0.0080, rear - 0.0042), turn=180, prefix=f'ac{k}-')
    sheet(case, st['body'], (0, 0.0012, -0.021), (0.436, h - 0.004), [(0, 0.052, 0.428, h - 0.062)] + [(x[0], 0.0030, 0.0660, 0.0440) for x in spread(6, 0.0712, 0, 0)])
    for x in spread(7, 0.0530, 0, 0):
        case.box(st['body'], (x[0], 0.0530, -0.022), (0.0010, h - 0.062, 0.600), skip='under back')
    case.box(st['body'], (0, 0.0505, -0.021), (0.436, 0.0012, 0.600))
    m.part('chassis', 'chassis', 'Chassis', case, ports='')
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.46, 0))
    m.part('front', 'chassis', 'Front frame and controls', end_caps(st, h), explode=(0, 0, 0.12))
    m.part('midplane', 'backplane', 'Midplane that joins sleds to fabric, power and air', board(0.420, 0.016, parts=0).box('pcb', (0, 0.002, 0), (0.428, h - 0.012, 0.004)), (0, 0.004, -0.628), inside=True)

    # one sled: a shallow open tray lying on its side, components facing right
    hs, ds = 0.2420, 0.590
    sled = Geo()
    sled.box('steel_galv', (-0.0245, 0, -0.018), (0.0012, hs, ds))
    for y in (0, hs - 0.0010):
        sled.box('steel_galv', (0, y, -0.018), (0.0490, 0.0010, ds))
    sled.box('pcb', (-0.0228, 0.004, -0.150), (0.0020, hs - 0.008, ds - 0.140), skip='left')
    sled.frame(st['bezel'], (0, -0.0004, -0.002), (0.0508, hs + 0.0008, 0.0155), (0.0030, 0.0050), inner=st['bezel'], back='void')
    sled.panel(st['mesh'], (0, 0.1500, -0.0060), (0.0445, 0.0870))
    for k in range(6):
        sled.add(carrier(0.0215, 0.0440, 0.100, st), (0.0112 * (1 if k % 2 else -1), 0.0070 + 0.0460 * (k // 2), -0.0030))
    sled.box(st['touch'], (0, hs - 0.0130, 0.0), (0.0340, 0.0060, 0.0120), bevel=0.0012, skip='back')
    sled.panel('led_green', (-0.014, 0.1490, -0.0056), (0.0035, 0.0020)).panel('led_blue', (0.014, 0.1490, -0.0056), (0.0035, 0.0020))
    sled.add(cage('usb'), (0, 0.1440, -0.0050))
    lid_side = Geo().box('steel_galv', (0, 0, 0), (0.0008, hs - 0.004, ds - 0.004))
    lid_side.box('steel_galv', (0.0004, 0.030, -0.04), (0.0012, hs - 0.07, ds - 0.10), bevel=0.0005, skip='left')
    chip = Geo().add(processor(0.084, 0.0360, 0.100, fins=24, pipes=0), roll=-90)
    mem = Geo().add(dimm_bank(3, 0.0062, st, h=0.0310), roll=-90)
    places = spread(8, 0.0530, 0.0530, 0)
    out = (0, 0, 0.72)
    # the first sled is modelled in full; the other seven are identical, so they are shown closed
    lay_out(m, 'sled', 'expansion', 'Compute sled', '', sled, places, explode=out)
    x7, y7 = places[-1][0], places[-1][1]
    m.part('sled-cover', 'chassis', 'Compute sled 8: side cover', lid_side, (x7 + 0.0238, y7 + 0.002, -0.020), (0.32, 0, 0.72), inside=True)
    seven = Geo()
    for k in range(7):
        seven.add(lid_side, (places[k][0], 0, 0))
    m.part('sled-covers', 'chassis', 'Side covers of sleds 1 to 7', seven, (0.0238, y7 + 0.002, -0.020), out, inside=True)
    for k, y in enumerate((0.062, 0.180), 1):
        m.part(f'sled-processor-{k}', 'processor', f'Compute sled 8: processor {k} of 2', chip, (x7 - 0.0215, y7 + y, -0.330), (0.16, 0, 0.72), inside=True)
    for k, y in enumerate((0.0110, 0.1210, 0.2310), 1):
        m.part(f'sled-memory-{k}', 'memory', f'Compute sled 8: memory bank {k} of 3', mem, (x7 - 0.0215, y7 + y, -0.312), (0.22, 0, 0.72), inside=True)

    front_psu = Geo().box('steel_galv', (0, 0, -0.012), (0.0650, 0.0430, 0.300), skip='front').panel('perf_steel', (0, 0, -0.012), (0.0650, 0.0430))
    front_psu.box('plastic_black', (0, 0.0060, -0.004), (0.0420, 0.0080, 0.0080), bevel=0.0012, skip='back').box(st['touch'], (0.0260, 0.0280, -0.006), (0.0100, 0.0110, 0.006), bevel=0.001, skip='back')
    front_psu.panel('led_green', (-0.0260, 0.0340, -0.0118), (0.003, 0.002))
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', front_psu, spread(6, 0.0712, 0.0035, -0.010), explode=(0, 0, 0.40))

    big = fan(0.1030, 0.1070, 0.150, st, seg=24, frame='plastic_dark', tab=False)
    big.box(st['hot'], (0, 0.0960, 0.0060), (0.030, 0.0060, 0.012), bevel=0.001, skip='back')
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', big, fans, explode=(0, 0, -0.30), turn=180)
    fabric = Geo().box('steel_galv', (0, 0, 0), (0.4180, 0.0460, 0.220), skip='').box(st['touch'], (0.1960, 0.0120, REAR_LIP), (0.0060, 0.0220, 0.0130), bevel=0.001, skip='back')
    fabric.box(st['touch'], (-0.1960, 0.0120, REAR_LIP), (0.0060, 0.0220, 0.0130), bevel=0.001, skip='back').panel('perf_steel', (0.110, 0.006, 0.0002), (0.150, 0.034))
    fabric.add(port_block('qsfp', 8, 1, port_kind='eth', pitch=(0.0222, 0.0102)), (-0.0850, 0.0180, 0.0030))
    fabric.add(cage('rj45'), (0.0170, 0.0165, 0.0030)).port('mgmt', 'mgmt', (0.0170, 0.0230, 0.003))
    lay_out(m, 'fabric', 'adapter', 'Fabric module', '', fabric, fabrics[::-1], explode=(0, 0.06, -0.52), turn=180, ports=lambda n: f'fab{n}-')
    cross = Geo().box('steel_galv', (0, 0, 0), (0.2020, 0.0385, 0.180)).panel('perf_steel', (0, 0.005, 0.0002), (0.160, 0.028)).box(st['touch'], (0.090, 0.010, 0.0080), (0.0060, 0.018, 0.009), bevel=0.001, skip='back')
    lay_out(m, 'crossbar', 'expansion', 'Expansion fabric module', '', cross, lower, explode=(0, 0, -0.42), turn=180)


@builds('gpu-server-8u')
def gpu_server(m: Model):
    """Eight accelerators on their own board in the upper chamber, the ordinary two-socket server underneath."""
    st, h, d = style('generic'), m.h, m.d
    rear = -(d - REAR_LIP)
    deck = 0.1000
    case = ears(st, h).add(tray(st, h, d))
    case.box(st['body'], (0, deck - 0.004, -0.020), (0.436, 0.0016, d - 0.034))
    slots = [0.1900 - 0.0422 * k for k in range(10)]
    psus = [(x, y, -d) for y in (0.1180, 0.1620) for x in (0.1500, 0.0, -0.1500)]
    rear_wall(case, st['body'], rear + 0.0008, h - 0.0020, [(x, 0.0080, 0.0170, 0.0760) for x in slots] + [(p[0], p[1], 0.1180, 0.0410) for p in psus])
    case.panel(st['perf'], (0, 0.2150, rear - 0.0004), (0.420, 0.128), 'back')
    for x in slots[:-1]:
        case.panel(st['perf'], (x - 0.0211, 0.0080, rear - 0.0004), (0.0170, 0.0760), 'back')
    m.part('chassis', 'chassis', 'Chassis', case)
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.62, 0))
    trim = end_caps(st, h)
    for y, t in ((0.0006, 0.0050), (0.0900, 0.0080), (h - 0.0066, 0.0060)):
        trim.box(st['bezel'], (0, y, -0.0004), (0.436, t, 0.0195), bevel=0.0012)
    for s in (-1, 1):
        trim.box(st['bezel'], (s * 0.2125, 0.0056, -0.0010), (0.0100, h - 0.0122, 0.018), skip='back')
    trim.panel(st['mesh'], (0.1040, 0.0056, -0.0040), (0.2060, 0.0844))
    m.part('front', 'chassis', 'Front frame', trim, explode=(0, 0, 0.52))
    m.part('panel', 'management', 'Operator panel', op_panel(st, 0.0900, 0.0400), (0.1500, 0.0280, -0.0008), (0, 0, 0.44))
    lay_out(m, 'drive', 'drive', 'NVMe drive', 'NVMe drives', carrier(0.0240, 0.0800, 0.110, st), [(-0.1920 + 0.0258 * k, 0.0078, -0.0012) for k in range(8)], explode=(0, 0, 0.26))
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', fan(0.1040, 0.0800, 0.090, st, seg=22), [(x[0], y, -0.0060) for y in (0.1010, 0.1835, 0.2660) for x in spread(4, 0.1050, 0, 0)], explode=(0, 0, 0.36))

    m.part('gpu-board', 'backplane', 'Accelerator board', board(0.420, 0.640, seed=30, parts=20, keep_clear=[(s * 0.105, -0.02 - 0.150 * k, 0.12, 0.145) for s in (-1, 1) for k in range(4)]), (0, deck + 0.004, -0.120), (0, 0.10, 0), inside=True)
    gpu = Geo().box('steel_bright', (0, 0, 0.003), (0.1140, 0.004, 0.140), bevel=0.0008, skip='under').box('pcb_dark', (0, 0.004, 0), (0.108, 0.004, 0.134), skip='under')
    gpu.add(heatsink(0.1060, 0.1300, 0.130, 22, base=0.010), (0, 0.008, -0.002))
    for k in range(5):
        gpu.cylinder('copper', (-0.040 + 0.020 * k, 0.110, -0.0005), 0.0038, 0.003, 'z', 10, caps='near')
    lay_out(m, 'gpu', 'accelerator', 'Accelerator', '', gpu, [(s * 0.1050, deck + 0.0065, -0.135 - 0.150 * k) for k in range(4) for s in (-1, 1)], explode=(0, 0.32, 0), inside=True)
    link = Geo()
    for k in range(4):
        link.add(heatsink(0.0400, 0.0600, 0.080, 10), (0, 0, -0.150 * k))
    m.part('gpu-switches', 'asic', 'Switch chips joining the accelerators', link, (0, deck + 0.0065, -0.165), (0, 0.20, 0), inside=True)

    m.part('board', 'backplane', 'System board', board(0.420, 0.560, seed=31, parts=24, keep_clear=[(0.109, -0.03, 0.21, 0.17), (-0.109, -0.03, 0.21, 0.17), (0, -0.37, 0.42, 0.19)]), (0, 0.0035, -0.160), (0, 0, -0.80), inside=True)
    lay_out(m, 'memory', 'memory', 'Memory bank', '', dimm_bank(8, 0.0074, st), [(x, 0.0057, -0.205) for x in (-0.1875, -0.0315, 0.0315, 0.1875)], explode=(0, 0.20, -0.80), inside=True, tail=', 8 DIMMs')
    lay_out(m, 'processor', 'processor', 'Processor', '', processor(0.082, 0.075, 0.108, fins=24, pipes=4), [(x, 0.0057, -0.218) for x in (-0.1095, 0.1095)], explode=(0, 0.12, -0.80), inside=True)
    kinds = ['qsfp2', 'qsfp2', 'qsfp2', 'qsfp2', 'eth2', 'fc2', 'qsfp2', 'qsfp2', 'qsfp2', 'qsfp2']
    card_row(m, st, kinds, slots, 0.0070, 0.0780, rear, depth=0.165, first=1, explode=(0, 0, -0.92))
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', psu(0.1180, 0.0420, 0.090, st, 'c20'), psus, explode=(0, 0, -0.30), turn=180, ports=lambda n: f'psu{n}-')
