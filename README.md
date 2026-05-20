# AirMonitor Web Migration

This directory contains the logic-first migration from the UWP app to a client-only PWA.

## What is here

- Shared place data with coordinates.
- Distance filtering for radius-based station lookup.
- Fetch-based API client for the public air monitoring API.
- Pollutant aggregation and PSI calculation.
- A service layer that produces a region summary for the UI.
- Unit tests for the core logic.

## Current scope

The initial migration focuses on the non-UI behavior:

- pick a place
- find stations within a radius
- fetch the latest station data
- surface the maximum value per pollutant
- compute PSI and dominant pollutant

## Next step

The app runs entirely in the browser and can be installed as a PWA.

## Run locally

- `npm start`
- open the local URL printed in the terminal

## Notes

- There is no backend in this version.
- If the public API requires credentials, they are supplied directly from the browser and stored locally on the device.
