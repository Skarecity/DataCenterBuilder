"""Tape libraries: cartridges in slots, a robot that carries them, drives at the rear."""
from __future__ import annotations

from geometry import Geo, Model
from kit import (REAR_LIP, board, builds, cage, cartridge, ears, end_caps, fan, inlet, lay_out, lid, op_panel, psu, rear_wall, sheet, spread,
                 style, tape_drive, tray)

FC = 'touch_blue'


def slot_wall(w, h, cols, *, mat='steel_black', depth=0.030) -> Geo:
    """A wall of cartridges seen edge on, in columns between upright dividers. Faces the viewer; its back is plain steel."""
    g, pitch = Geo(), w / cols
    g.box(mat, (0, 0, -depth - 0.080), (w, h, 0.004))
    for c in range(cols):
        x = (c - (cols - 1) / 2) * pitch
        rows = int(h / 0.088)
        g.box('cartridge_wall', (x, (h - rows * 0.088) / 2, -0.012), (0.1050, rows * 0.088, 0.090), skip='back top under left right')
    for c in range(cols + 1):
        g.box(mat, ((c - cols / 2) * pitch, 0, 0), (pitch - 0.1050 if 0 < c < cols else 0.0060, h, 0.080), skip='back')
    for y in (0, h - 0.012):
        g.box(mat, (0, y, 0.002), (w, 0.012, 0.086), skip='back')
    return g


def gripper(st) -> Geo:
    """The picking hand: a cradle with two jaws and a cartridge half drawn in. Faces the viewer."""
    g = Geo()
    g.box('steel_graphite', (0, -0.012, -0.020), (0.150, 0.0100, 0.150), bevel=0.002)
    for s in (-1, 1):
        g.box('aluminium', (s * 0.0640, -0.002, -0.010), (0.0100, 0.0320, 0.140), bevel=0.0015)
        g.box(st['hot'], (s * 0.0610, 0.0040, 0.0060), (0.0060, 0.0130, 0.022), bevel=0.001)
    g.box('plastic_dark', (0, 0.0330, -0.060), (0.138, 0.030, 0.085), bevel=0.003).panel('led_green', (0.045, 0.0480, -0.0598), (0.010, 0.004))
    g.add(cartridge(), (0, 0.0, 0.004))
    return g


def drive_sled(st, w=0.150, h=0.060, d=0.300) -> Geo:
    """A hot-swap drive sled seen from behind: fan, two Fibre Channel ports, handle. The drive's mouth faces the robot."""
    g = Geo()
    g.box('steel_galv', (0, 0, -0.010), (w, h, d - 0.014), bevel=0.0008, skip='front').box('steel_bright', (0, 0, -0.0088), (w, h, 0.0012), skip='back')
    g.add(fan(0.0480, 0.0480, 0.004, st, seg=12, tab=False, rear=False, lite=True), (-w * 0.30, h * 0.10, -0.0060))
    for k in range(2):
        x = w * 0.08 + k * 0.0170
        g.add(cage('sfp', optic=FC), (x, h * 0.16, -0.0058)).port(f'fc{k}', 'fc', (x, h * 0.16 + 0.004, -0.0058))
    g.box('plastic_black', (w * 0.10, h * 0.62, 0), (0.060, 0.0080, 0.0088), bevel=0.0012, skip='back').box(st['touch'], (w * 0.40, h * 0.18, -0.002), (0.0080, h * 0.6, 0.0070), bevel=0.001, skip='back')
    g.panel('led_green', (w * 0.10, h * 0.48, -0.0086), (0.003, 0.002)).panel('led_amber', (w * 0.10 + 0.008, h * 0.48, -0.0086), (0.003, 0.002))
    g.add(tape_drive(st, w - 0.004, h - 0.012, 0.020), (0, 0.006, -d), turn=180)
    return g


# ---------------------------------------------------------------- floor-standing

def shell_sides(m, w, h, d, mat, labels=('Left side panel', 'Right side panel')):
    for s, label in zip((-1, 1), labels):
        g = Geo().box(mat, (s * (w / 2 - 0.0010), 0.055, -0.040), (0.0020, h - 0.075, d - 0.062), skip='')
        for f in (0.33, 0.66):
            g.box(mat, (s * (w / 2 - 0.0004), 0.055 + (h - 0.075) * f, -0.060), (0.0008, 0.010, d - 0.100), skip='left' if s > 0 else 'right')
        m.part(f'side-{"left" if s < 0 else "right"}', 'chassis', label, g, explode=(s * 0.55, 0, 0))


@builds('tape-library-frame')
def library_frame(m: Model):
    """Cartridges stand in walls behind the door and in front of the drives; the robot runs in the aisle between them."""
    st, w, h, d = style('ibm'), m.w, m.h, m.d
    rear = -d
    base = Geo()
    for sx in (-1, 1):
        for z in (-0.045, -(d - 0.045)):
            base.box('steel_galv', (sx * (w / 2 - 0.022), 0.040, z + 0.015), (0.030, h - 0.055, 0.030), skip='top under')
        for z in (-0.080, -(d - 0.080)):
            base.cylinder('rubber', (sx * (w / 2 - 0.060), 0.0120, z), 0.0240, 0.0120, 'y', 12).cylinder('steel_bright', (sx * (w / 2 - 0.060), 0.050, z), 0.0100, 0.040, 'y', 8)
    base.box('steel_charcoal', (0, 0.040, -0.0420), (w - 0.006, 0.040, d - 0.060), bevel=0.003)
    base.box('steel_charcoal', (0, h - 0.0200, -0.0420), (w - 0.002, 0.0200, d - 0.060), bevel=0.004)
    base.panel('rubber', (0, h + 0.0002, -(d - 0.240)), (0.420, 0.100), 'top')
    m.part('frame', 'chassis', 'Frame, base and roof', base)
    shell_sides(m, w, h, d, 'steel_charcoal')

    # front door: a window on the left, two import and export stations and a small display on the right
    dw, dh, dy = w - 0.004, h - 0.062, 0.050
    win_x, win_w, win_y, win_h = -0.150, 0.400, 0.330, 1.260
    door = sheet(Geo(), 'steel_black', (0, dy, -0.0030), (dw, dh), [(win_x, win_y - dy, win_w, win_h), (0.215, 0.700 - dy, 0.170, 0.300), (0.215, 1.080 - dy, 0.170, 0.300)], thickness=0.030)
    door.frame('steel_charcoal', (win_x, win_y - 0.012, -0.0010), (win_w + 0.024, win_h + 0.024, 0.006), 0.012, outer=True)
    door.panel('glass', (win_x, win_y, -0.0120), (win_w, win_h))
    door.box('plastic_black', (dw / 2 - 0.022, 0.860, 0), (0.0180, 0.170, 0.0035), bevel=0.001, skip='back').panel(st['touch'], (dw / 2 - 0.022, 0.990, 0.0002), (0.009, 0.022))
    door.box('plastic_black', (0.215, 1.460, -0.0005), (0.170, 0.110, 0.0030), bevel=0.001, skip='back').panel('screen', (0.215, 1.472, -0.0002), (0.146, 0.086), fit=True)
    m.part('door', 'chassis', 'Front door with window and touch screen', door, explode=(-1.05, 0, 0.55))
    station = Geo()
    station.frame('steel_charcoal', (0, 0, -0.0006), (0.170, 0.300, 0.130), 0.010, back='steel_black')
    for k in range(10):
        station.add(cartridge(), (0, 0.0190 + k * 0.0262, -0.022))
    station.panel('glass', (0, 0.010, -0.0060), (0.150, 0.280))
    lay_out(m, 'io-station', 'tape-media', 'Import and export station', '', station, [(0.215, 1.080, 0), (0.215, 0.700, 0)], explode=(0, 0, 0.42), tail=', for loading cartridges without opening the door')

    # cartridge walls: one behind the door facing backwards, one across the aisle facing forwards
    cols, wall_w = 6, 0.700
    lights = Geo().box('lamp', (-0.352, 0.330, -0.060), (0.0080, 1.260, 0.0080)).box('lamp', (0.060, 0.330, -0.060), (0.0080, 1.260, 0.0080))
    m.part('lights', 'other', 'Work lights behind the window', lights, inside=True)
    m.part('slots-door', 'tape-media', 'Cartridge slots on the door side', slot_wall(0.350, 1.300, 3), (0.170, 0.330, -0.190), (0.75, 0, 0.10), 180, inside=True)
    m.part('slots-lower', 'tape-media', 'Cartridge slots on the drive side, several deep in every slot', slot_wall(wall_w, 0.880, cols), (0, 0.170, -0.560), (0, 0, 0.0), inside=True)
    m.part('slots-upper', 'tape-media', 'Cartridge slots beside the drives', slot_wall(0.110, 0.560, 1), (0.290, 1.110, -0.560), (0, 0, 0.0), inside=True)
    deep = Geo()
    for c in range(cols):
        deep.box('steel_black', ((c - 2.5) * wall_w / cols, 0, 0), (0.110, 0.860, 0.360), skip='front back')
    m.part('slots-deep', 'chassis', 'Channels holding the deeper cartridges in each slot', deep, (0, 0.180, -0.680), inside=True)

    # the robot: rails along the frame, an upright mast, a hand that turns to face either wall
    rail = Geo()
    for y, z in ((0.0950, -0.330), (0.0950, -0.430), (1.700, -0.380)):
        rail.box('steel_bright', (0, y, z), (w - 0.050, 0.014, 0.022), bevel=0.002)
    rail.box('rubber', (0, 0.0890, -0.385), (w - 0.060, 0.006, 0.020), skip='under')
    m.part('rail', 'robotics', 'Rails the robot travels along, frame to frame', rail, inside=True)
    mast = Geo()
    mast.box('steel_graphite', (0, 0.110, -0.310), (0.190, 0.045, 0.170), bevel=0.004).box('steel_graphite', (0, 1.660, -0.340), (0.120, 0.036, 0.100), bevel=0.004)
    for s in (-1, 1):
        mast.box('aluminium', (s * 0.070, 0.150, -0.440), (0.020, 1.515, 0.026), bevel=0.002)
    mast.box('rubber', (0, 0.155, -0.452), (0.014, 1.505, 0.004))
    for x in (-0.055, 0.055):
        mast.cylinder('plastic_dark', (x, 0.190, -0.360), 0.024, 0.036, 'y', 14)
    mast.tube('cable_black', [(0.090, 0.160, -0.460), (0.090, 0.600, -0.460), (0.060, 0.820, -0.460)], 0.008, 6)
    m.part('mast', 'robotics', 'Robot mast', mast, (-0.180, 0, 0), (0, 0, 0.95), inside=True)
    m.part('hand', 'robotics', 'Robot hand, holding a cartridge', gripper(st), (-0.180, 0.930, -0.300), (0, 0, 1.10), inside=True)

    # drives: four by four in the upper rear
    drive_x, drive_y = [0.215 - 0.158 * k for k in range(4)], [1.560 - 0.128 * k for k in range(4)]
    back = Geo()
    sheet(back, 'steel_charcoal', (0, 0.055, 0), (w - 0.012, h - 0.075), [(-x, y - 0.055 - 0.0010, 0.152, 0.062) for y in drive_y for x in drive_x] + [(0.290 * s, 0.620 - 0.055, 0.100, 0.300) for s in (1,)] + [(-0.100, 0.620 - 0.055, 0.300, 0.300)])
    back.box('steel_charcoal', (0, 0.090, 0.0006), (w - 0.120, 0.420, 0.0010), skip='back').box('plastic_black', (0.270, 0.300, 0.0050), (0.0140, 0.100, 0.0045), bevel=0.001, skip='back')
    m.part('rear-panel', 'chassis', 'Rear panel', back, (0, 0, rear + 0.0120), (0, 0, -0.30), 180)
    lay_out(m, 'drive', 'tape-drive', 'Tape drive', '', drive_sled(st), [(x, y, rear + 0.0005) for y in drive_y for x in drive_x], explode=(0, 0, -0.62), turn=180, ports=lambda n: f'd{n}-')
    lay_out(m, 'psu', 'psu', 'Power supply', '', psu(0.0960, 0.1450, 0.300, st, 'c20', upright=True), [(-0.290, 0.6225, rear), (-0.290, 0.7725, rear)], explode=(0, 0, -0.62), turn=180, ports=lambda n: f'psu{n}-')
    control = Geo().box('steel_galv', (0, 0, -0.008), (0.2960, 0.2960, 0.240), bevel=0.001).panel('perf_steel', (0, 0.160, -0.0078), (0.270, 0.120))
    for k in range(4):
        control.add(cage('rj45'), (-0.120 + 0.018 * k, 0.060, -0.0050)).port(f'{k}', 'mgmt' if k < 2 else 'eth', (-0.120 + 0.018 * k, 0.067, -0.0050))
    control.add(cage('usb'), (-0.040, 0.062, -0.0050)).box('plastic_black', (0.060, 0.030, 0), (0.120, 0.012, 0.008), bevel=0.002, skip='back')
    m.part('control', 'management', 'Library controller', control, (0.100, 0.622, rear + 0.002), (0, 0, -0.50), 180, ports='lan')


@builds('tape-library-rack')
def library_rack(m: Model):
    """Rack-sized and dense: cartridges stacked many deep on both sides of a narrow robot shaft."""
    st, w, h, d = style('ibm'), m.w, m.h, m.d
    rear = -d
    base = Geo()
    for sx in (-1, 1):
        for z in (-0.045, -(d - 0.075)):
            base.box('steel_black', (sx * (w / 2 - 0.018), 0.045, z), (0.030, h - 0.058, 0.030), skip='top under')
        for z in (-0.180, -(d - 0.200)):
            base.cylinder('rubber', (sx * (w / 2 - 0.080) + 0.014, 0.0302, z), 0.0300, 0.028, 'x', 14).box('steel_bright', (sx * (w / 2 - 0.080), 0.0300, z + 0.016), (0.040, 0.0150, 0.032), skip='top')
    base.box('steel_charcoal', (0, 0.045, -0.0420), (w - 0.0052, 0.036, d - 0.070), bevel=0.003).box('steel_charcoal', (0, h - 0.0180, -0.0400), (w - 0.002, 0.0180, d - 0.066), bevel=0.004)
    for y in (0.300, 1.640):
        base.box('steel_galv', (0, y, -0.380), (w - 0.040, 0.0040, 0.860))
    base.panel('rubber', (0, h + 0.0002, -(d - 0.240)), (0.340, 0.100), 'top')
    m.part('frame', 'chassis', 'Frame, base and roof', base)
    shell_sides(m, w, h, d, 'steel_charcoal')
    dw, dh, dy = w - 0.004, h - 0.060, 0.050
    door = sheet(Geo(), 'steel_black', (0, dy, -0.0030), (dw, dh), [(0, 0.560 - dy, 0.130, 1.180)], thickness=0.030)
    door.frame('steel_charcoal', (0, 0.550, -0.0010), (0.150, 1.200, 0.006), 0.010).panel('glass', (0, 0.560, -0.0120), (0.130, 1.180))
    for y in (0.480, 1.830):
        door.panel('void', (0, y, -0.0028), (dw - 0.010, 0.0030))
    door.box('plastic_black', (dw / 2 - 0.022, 0.960, 0), (0.0180, 0.160, 0.0035), bevel=0.001, skip='back').panel(st['touch'], (dw / 2 - 0.022, 1.080, 0.0002), (0.009, 0.022))
    m.part('door', 'chassis', 'Front door with a window onto the robot shaft', door, explode=(-0.90, 0, 0.45))
    bank = Geo()  # cartridges lie edge on to the shaft, in tiers
    rows, tiers = 14, 5
    bank.box('steel_black', (0.1080, 0, 0), (0.0030, rows * 0.088, 0.600))
    for t in range(tiers):
        bank.face('cartridge_wall', [(-0.0900, 0, -0.118 * t - 0.006), (-0.0900, 0, -0.118 * t - 0.112), (-0.0900, rows * 0.088, -0.118 * t - 0.112), (-0.0900, rows * 0.088, -0.118 * t - 0.006)], [(-1, 0, 0)] * 4,
                  [(0, 0), (0.108, 0), (0.108, rows * 0.088), (0, rows * 0.088)])
    for t in range(tiers + 1):
        bank.box('steel_black', (0.0060, 0, -0.118 * t + 0.003), (0.2030, rows * 0.088, 0.0060))
    bank.box('steel_black', (0.0060, -0.006, 0.004), (0.2030, 0.006, 0.604)).box('steel_black', (0.0060, rows * 0.088, 0.004), (0.2030, 0.006, 0.604))
    bank.panel('cartridge_wall', (0.0060, 0, 0.0042), (0.108, rows * 0.088))
    m.part('slots-right', 'tape-media', 'Cartridge slots right of the shaft, stacked five deep', bank, (0.176, 0.345, -0.110), (0.75, 0, 0), inside=True)
    mirrored = Geo()
    for t in range(tiers):
        mirrored.face('cartridge_wall', [(0.0900, 0, -0.118 * t - 0.112), (0.0900, 0, -0.118 * t - 0.006), (0.0900, rows * 0.088, -0.118 * t - 0.006), (0.0900, rows * 0.088, -0.118 * t - 0.112)], [(1, 0, 0)] * 4,
                      [(0, 0), (0.108, 0), (0.108, rows * 0.088), (0, rows * 0.088)])
    for t in range(tiers + 1):
        mirrored.box('steel_black', (-0.0060, 0, -0.118 * t + 0.003), (0.2030, rows * 0.088, 0.0060))
    mirrored.box('steel_black', (-0.1080, 0, 0), (0.0030, rows * 0.088, 0.600)).box('steel_black', (-0.0060, -0.006, 0.004), (0.2030, 0.006, 0.604)).box('steel_black', (-0.0060, rows * 0.088, 0.004), (0.2030, 0.006, 0.604))
    mirrored.panel('cartridge_wall', (-0.0060, 0, 0.0042), (0.108, rows * 0.088))
    m.part('slots-left', 'tape-media', 'Cartridge slots left of the shaft, stacked five deep', mirrored, (-0.176, 0.345, -0.110), (-0.75, 0, 0), inside=True)
    m.part('lights', 'other', 'Work light in the robot shaft', Geo().box('lamp', (0, 1.700, -0.060), (0.120, 0.0080, 0.0080)).box('lamp', (0, 0.540, -0.050), (0.120, 0.0080, 0.0080)), inside=True)
    rail = Geo()
    for y in (0.312, 1.618):
        for x in (-0.035, 0.035):
            rail.box('steel_bright', (x, y, -0.100), (0.012, 0.012, 0.640), bevel=0.002)
    m.part('rail', 'robotics', 'Rails along the shaft', rail, inside=True)
    for n, z, y in ((1, -0.170, 0.780), (2, -0.500, 1.210)):
        m.part(f'robot-{n}', 'robotics', f'Robot {n} of 2: if one stops, the other takes over', shaft_robot(y), (0, 0, z), (0, 0, 0.95 if n == 1 else 0.70), inside=True)
    # drives in the middle of the rear, either side of centre
    drive_x, ys = [0.0850, -0.0850], [1.500 - 0.105 * k for k in range(7)]
    shroud = Geo()
    sheet(shroud, 'steel_charcoal', (0, 0.055, 0), (w - 0.012, h - 0.075), [(-x, y - 0.0565, 0.152, 0.062) for y in ys for x in drive_x] + [(0, 0.560 - 0.055, 0.440, 0.120)])
    shroud.panel('perf_steel', (0, 1.660, 0.0003), (0.480, 0.300)).panel('perf_steel', (0, 0.110, 0.0003), (0.480, 0.360))
    m.part('rear-panel', 'chassis', 'Rear panel', shroud, (0, 0, rear + 0.0120), (0, 0, -0.30), 180)
    lay_out(m, 'drive', 'tape-drive', 'Tape drive', '', drive_sled(st, d=0.340), [(x, y, rear + 0.0005) for y in ys for x in drive_x], explode=(0, 0, -0.62), turn=180, ports=lambda n: f'd{n}-')
    lay_out(m, 'psu', 'psu', 'Power supply', '', psu(0.0900, 0.1150, 0.300, st, 'c20', upright=True), [(s * 0.1720, 0.5625, rear) for s in (1, -1)], explode=(0, 0, -0.62), turn=180, ports=lambda n: f'psu{n}-')
    control = Geo().box('steel_galv', (0, 0, -0.008), (0.2460, 0.1150, 0.240), bevel=0.001).panel('perf_steel', (0, 0.055, -0.0078), (0.220, 0.050))
    for k in range(4):
        control.add(cage('rj45'), (-0.090 + 0.018 * k, 0.020, -0.0050)).port(f'{k}', 'mgmt' if k < 2 else 'eth', (-0.090 + 0.018 * k, 0.027, -0.0050))
    control.box('plastic_black', (0.060, 0.022, 0), (0.090, 0.012, 0.008), bevel=0.002, skip='back')
    m.part('control', 'management', 'Library controller', control, (0, 0.5625, rear + 0.002), (0, 0, -0.50), 180, ports='lan')


def shaft_robot(y: float) -> Geo:
    """A narrow mast between two rails, its hand at height y."""
    g = Geo()
    hand = Geo().box('steel_graphite', (0, -0.012, 0.010), (0.118, 0.010, 0.120), bevel=0.002).add(cartridge(), (0, 0, 0.006))
    for s in (-1, 1):
        hand.box('touch_terracotta', (s * 0.0560, 0.004, 0.012), (0.006, 0.012, 0.030), bevel=0.001)
    g.box('steel_graphite', (0, 0.326, 0), (0.110, 0.030, 0.120), bevel=0.003).box('steel_graphite', (0, 1.584, 0), (0.110, 0.030, 0.120), bevel=0.003)
    g.box('aluminium', (0, 0.350, -0.099), (0.030, 1.240, 0.020), bevel=0.002).box('rubber', (0, 0.350, -0.0965), (0.012, 1.240, 0.0040))
    return g.add(hand, (0, y, 0))


# ---------------------------------------------------------------- rack-mounted

def magazine(st, cols, rows, *, w=0.112, h=0.112) -> Geo:
    """A pull-out tray of cartridges, lying flat with their labels to the robot. Handle at z = 0."""
    g, length = Geo(), cols * 0.1110 + 0.018
    g.box('steel_black', (0, 0, -0.012), (w, 0.0016, length)).box(st['bezel'], (0, 0, -0.002), (w, h, 0.012), bevel=0.002)
    g.box('plastic_black', (0, h * 0.30, 0), (w * 0.6, h * 0.22, 0.004), bevel=0.0012, skip='back').box(st['touch'], (w * 0.40, h * 0.30, 0), (0.0050, h * 0.22, 0.003), skip='back')
    for c in range(cols + 1):
        g.box('plastic_dark', (0, 0.0016, -0.0140 - c * 0.1110), (w - 0.002, h - 0.006, 0.0024), skip='under')
    tape = Geo().box('cartridge', (0, 0, 0), (0.1020, 0.0215, 0.1054), bevel=0.0012, skip='under')
    tape.box('label', (0, 0.0045, -0.0180), (0.1024, 0.0125, 0.0660), skip='top under front back')
    tape.panel('plastic_grey', (0, 0.0217, -0.022), (0.052, 0.060), 'top')
    for c in range(cols):
        for r in range(rows):
            g.add(tape, (0, 0.0040 + r * 0.0265, -0.0170 - c * 0.1110))
    return g


@builds('tape-library-3u')
def library_3u(m: Model):
    """Two magazines run front to back; the robot travels between them to drives at the rear."""
    st, h, d = style('ibm'), m.h, m.d
    rear = -(d - REAR_LIP)
    drives = [(0.1220, 0.0060 + 0.0420 * k, -d) for k in range(3)]
    supplies = [(-0.1700, 0.0060 + 0.0620 * k, -d) for k in range(2)]
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0010, h - 0.0020, [(x, y, 0.1500, 0.0408) for x, y, _ in drives] + [(x, y, 0.0820, 0.0590) for x, y, _ in supplies] + [(-0.0440, 0.0060, 0.1520, 0.1180)])
    m.part('chassis', 'chassis', 'Chassis', case)
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.50, 0))
    trim = end_caps(st, h)
    for y, t in ((0.0006, 0.0050), (h - 0.0060, 0.0054)):
        trim.box(st['bezel'], (0, y, -0.0004), (0.436, t, 0.0195), bevel=0.0012)
    trim.box(st['bezel'], (0, 0.0056, -0.0040), (0.200, h - 0.0116, 0.0160), skip='back')
    trim.panel(st['mesh'], (0, 0.0080, -0.0037), (0.190, 0.0300)).add(op_panel(st, 0.150, 0.0440), (0, 0.0760, -0.0030))
    trim.frame(st['cap'], (0, 0.0430, -0.0030), (0.128, 0.0270, 0.0080), 0.0020, back='void').panel('plastic_dark', (0, 0.0460, -0.0060), (0.122, 0.021))
    m.part('front', 'chassis', 'Front panel with display and mail slot', trim, explode=(0, 0, 0.85))
    mag = magazine(st, 5, 4, h=h - 0.0124)
    m.part('magazine-left', 'tape-media', 'Left magazine, 20 cartridges', mag, (-0.1600, 0.0058, -0.0010), (-0.14, 0, 0.62))
    m.part('magazine-right', 'tape-media', 'Right magazine, 20 cartridges', mag, (0.1600, 0.0058, -0.0010), (0.14, 0, 0.62))
    rail = Geo()
    for s in (-1, 1):
        rail.box('steel_bright', (s * 0.0920, 0.0030, -0.030), (0.0080, 0.0100, 0.590), bevel=0.001).box('rubber', (s * 0.0920, 0.0130, -0.030), (0.0040, 0.0020, 0.590), skip='under')
    m.part('rail', 'robotics', 'Rails the robot travels along', rail, inside=True)
    robot = Geo().box('steel_graphite', (0, 0.0160, 0), (0.190, 0.0060, 0.130), bevel=0.0015)
    for sx in (-1, 1):
        for z in (-0.006, -0.112):
            robot.cylinder('steel_bright', (sx * 0.0840, 0.1240, z), 0.0040, 0.102, 'y', 8)
        robot.cylinder('plastic_dark', (sx * 0.0840 , 0.0340, -0.058), 0.0100, 0.012, 'y', 12)
    robot.box('aluminium', (0, 0.0560, -0.003), (0.156, 0.0050, 0.122), bevel=0.001).add(cartridge(), (0, 0.0612, -0.008)).box(st['hot'], (0.0620, 0.0612, -0.020), (0.0080, 0.0160, 0.040), bevel=0.001).box(st['hot'], (-0.0620, 0.0612, -0.020), (0.0080, 0.0160, 0.040), bevel=0.001)
    robot.box('pcb', (0.050, 0.0222, -0.020), (0.050, 0.0016, 0.050))
    m.part('robot', 'robotics', 'Robot: lifts, turns and carries one cartridge', robot, (0, 0, -0.340), (0, 0.24, 0), inside=True)
    sled = Geo().box('steel_galv', (0, 0, -0.010), (0.1490, 0.0395, 0.186), bevel=0.0008, skip='front').box('steel_bright', (0, 0, -0.0088), (0.1490, 0.0395, 0.0012), skip='back')
    sled.add(fan(0.0360, 0.0360, 0.004, st, seg=12, tab=False, rear=False, lite=True), (-0.0500, 0.0018, -0.0060))
    for k in range(2):
        sled.add(cage('sfp', optic=FC), (0.0050 + 0.0170 * k, 0.0070, -0.0058)).port(f'fc{k}', 'fc', (0.0050 + 0.0170 * k, 0.0113, -0.0058))
    sled.box('plastic_black', (0.0200, 0.0255, 0), (0.0600, 0.0070, 0.0088), bevel=0.0012, skip='back').box(st['touch'], (0.0680, 0.0070, -0.002), (0.0060, 0.0240, 0.0070), bevel=0.001, skip='back').panel('led_green', (0.050, 0.012, -0.0086), (0.003, 0.002))
    sled.add(tape_drive(st, 0.146, 0.0375, 0.020), (0, 0.001, -0.200), turn=180)
    lay_out(m, 'drive', 'tape-drive', 'Tape drive', '', sled, drives, explode=(0.06, 0, -0.34), turn=180, ports=lambda n: f'd{n}-')
    lay_out(m, 'psu', 'psu', 'Power supply', '', psu(0.0810, 0.0580, 0.180, st), supplies, explode=(-0.06, 0, -0.34), turn=180, ports=lambda n: f'psu{n}-')
    control = Geo().box('steel_galv', (0, 0, -0.010), (0.1500, 0.1160, 0.110), bevel=0.0008).panel('perf_steel', (0, 0.0560, -0.0098), (0.134, 0.050))
    for k in range(2):
        control.add(cage('rj45'), (-0.050 + 0.018 * k, 0.0200, -0.0070)).port(f'{k}', 'mgmt', (-0.050 + 0.018 * k, 0.0267, -0.0070))
    control.add(cage('usb'), (0.000, 0.0220, -0.0070)).box('plastic_black', (0.045, 0.0220, 0), (0.050, 0.0080, 0.0098), bevel=0.0012, skip='back')
    m.part('control', 'management', 'Library controller', control, (-0.0440, 0.0070, -d), (0, 0, -0.26), 180, ports='lan')


@builds('tape-autoloader-1u')
def autoloader(m: Model):
    """Nine cartridges in two magazines, one drive, one small robot between them."""
    st, h, d = style('ibm'), m.h, m.d
    rear = -(d - REAR_LIP)
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.0010, h - 0.0020, [(0.0800, 0.0022, 0.1500, 0.0385), (-0.1650, 0.0022, 0.0820, 0.0385)])
    lan = Geo().add(cage('rj45'), (0, 0, 0)).port('0', 'mgmt', (0, 0.0067, 0)).add(cage('usb'), (-0.022, 0.002, 0))
    case.add(lan, (-0.0560, 0.0120, rear - 0.002), turn=180, prefix='lan')
    m.part('chassis', 'chassis', 'Chassis', case, ports='')
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.36, 0))
    trim = end_caps(st, h)
    for y, t in ((0.0006, 0.0034), (h - 0.0040, 0.0036)):
        trim.box(st['bezel'], (0, y, -0.0004), (0.436, t, 0.0195), bevel=0.0010)
    trim.box(st['bezel'], (0, 0.0040, -0.0040), (0.204, h - 0.0080, 0.0160), skip='back').add(op_panel(st, 0.110, 0.0300), (0.020, 0.0065, -0.0030)).panel(st['mesh'], (-0.070, 0.0065, -0.0037), (0.050, 0.030))
    m.part('front', 'chassis', 'Front panel with display', trim, explode=(0, 0, 0.72))
    left, right = magazine(st, 4, 1, h=h - 0.0080), magazine(st, 5, 1, h=h - 0.0080)
    m.part('magazine-left', 'tape-media', 'Left magazine, 4 cartridges', left, (-0.1600, 0.0038, -0.0010), (-0.12, 0, 0.52))
    m.part('magazine-right', 'tape-media', 'Right magazine, 5 cartridges', right, (0.1600, 0.0038, -0.0010), (0.12, 0, 0.52))
    rail = Geo()
    for s in (-1, 1):
        rail.box('steel_bright', (s * 0.0880, 0.0020, -0.030), (0.0060, 0.0060, 0.500), bevel=0.0008)
    m.part('rail', 'robotics', 'Rails the robot travels along', rail, inside=True)
    robot = Geo().box('steel_graphite', (0, 0.0084, 0), (0.180, 0.0036, 0.124), bevel=0.001).add(cartridge(), (0, 0.0122, -0.010))
    for s in (-1, 1):
        robot.box(st['hot'], (s * 0.0620, 0.0122, -0.020), (0.0070, 0.0140, 0.040), bevel=0.001).box('pcb', (s * 0.078, 0.0122, -0.02), (0.018, 0.0012, 0.080))
    m.part('robot', 'robotics', 'Robot: carries one cartridge', robot, (0, 0, -0.300), (0, 0.17, 0), inside=True)
    sled = Geo().box('steel_galv', (0, 0, -0.010), (0.1480, 0.0375, 0.176), bevel=0.0008, skip='front').box('steel_bright', (0, 0, -0.0088), (0.1480, 0.0375, 0.0012), skip='back')
    sled.add(fan(0.0340, 0.0340, 0.004, st, seg=12, tab=False, rear=False, lite=True), (-0.0500, 0.0018, -0.0060))
    for k in range(2):
        sled.add(cage('sas'), (0.0050 + 0.0190 * k, 0.0070, -0.0058)).port(f'sas{k}', 'sas', (0.0050 + 0.0190 * k, 0.0120, -0.0058))
    sled.box('plastic_black', (0.0200, 0.0245, 0), (0.0600, 0.0070, 0.0088), bevel=0.0012, skip='back').add(tape_drive(st, 0.146, 0.0360, 0.020), (0, 0.0008, -0.190), turn=180)
    m.part('drive', 'tape-drive', 'Tape drive', sled, (0.0800, 0.0026, -d), (0.04, 0, -0.30), 180, ports='d1-')
    m.part('psu', 'psu', 'Power supply', psu(0.0810, 0.0378, 0.180, st), (-0.1650, 0.0026, -d), (-0.04, 0, -0.30), 180, ports='psu1-')
