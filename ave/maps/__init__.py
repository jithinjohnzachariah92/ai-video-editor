"""Animated route maps drawn from OpenStreetMap data (no tile service, no API key).

  web_mercator        lat/lon <-> metres on a flat map
  osm_download        fetch map data for an area once (Overpass API) and cache it in the workspace
  map_features        OSM elements -> drawable layers (water, parks, buildings, roads by class)
  walking_routes      street / river graphs and shortest paths between places
  map_themes          day and night colour palettes
  base_map_drawing    draw the static map for an area at a given scale (antialiased)
  journey             the trip in a storyboard: places, legs, routed paths, distances, times
  route_animation     one map shot: camera moves, route line drawing, pins, labels -> 4K clip

The rendered clips are ordinary silent videos, so the render pipeline treats them like footage.
Map data (c) OpenStreetMap contributors, ODbL: every map frame carries that credit.
"""
