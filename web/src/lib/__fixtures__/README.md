# Test fixtures

- `ome_*.ome.tif`, `v2.zarr`, `v3.zarr`: generated for these tests with tifffile and zarr. Channel c, pixel (y, x) = c·1000 + y·4 + x mod 4.
- `multi_zstd.czi`, `mosaic_raw.czi`, `rgb_zstd0.czi`: generated for these tests with Zeiss's pylibCZIrw.
- `BF007.nd2`: sample Nikon ND2 file © Maxime Woringer, CC BY 4.0, from the OME sample image repository (downloads.openmicroscopy.org/images/ND2/maxime).
- `PR2729_frameOrderCombinedScanTypes.lif`: sample Leica LIF file © Michael Goelzer, CC BY 4.0, from the OME sample image repository (downloads.openmicroscopy.org/images/Leica-LIF/michael).

CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
