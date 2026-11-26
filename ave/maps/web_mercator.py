"""Spherical Web Mercator: lat/lon <-> metres on a flat map (y grows downwards, like images).

Distances in projected metres are stretched by 1/cos(lat); `ground_metres_per_unit` converts back.
"""
import math

EARTH_RADIUS = 6378137.0


def to_xy(lat, lon):
    x = math.radians(lon) * EARTH_RADIUS
    y = -math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * EARTH_RADIUS
    return x, y


def to_latlon(x, y):
    lon = math.degrees(x / EARTH_RADIUS)
    lat = math.degrees(2 * math.atan(math.exp(-y / EARTH_RADIUS)) - math.pi / 2)
    return lat, lon


def ground_metres_per_unit(lat):
    """Real metres on the ground per projected metre at this latitude."""
    return math.cos(math.radians(lat))


def haversine_metres(a, b):
    """Great-circle distance between two (lat, lon) points."""
    lat1, lon1, lat2, lon2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h))
