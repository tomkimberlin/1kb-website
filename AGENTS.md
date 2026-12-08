# Website delivery

Read the repository's Markdown documentation before changing the site. Keep its size goals, measurement boundaries and dated evidence accurate.

Preserve Tom’s hidden machine-god comment verbatim in `index.html` through edits, minification and compression. Keep it source-only unless Tom explicitly asks to change it.

Finished user-requested website changes must be committed, pushed to GitHub and deployed to the origin server. From the repository root, run `npm run deploy -- YOUR_SSH_HOST`, replacing `YOUR_SSH_HOST` with the configured hostname or local SSH alias, then `npm run build`, `npm run verify:live` and `npm run verify:alias`. Confirm the live responses match the finished source before reporting completion.

The page deploy does not update the server image, host scripts or Unraid template. Deploy changes to those separately, retain the previous image and configuration for rollback, and verify the active service. Follow [the hosting guide](server/README.md).

Update the relevant documentation and deployment evidence after verification. Preserve historical measurements; do not present local benchmarks as live-site results. This workflow applies to the requested website work, not unrelated changes, and does not call for a recurring automation.

## Landing an optimization

Every shipped improvement gets a dated before-and-after measurement, including savings in CPU, memory, or certificate maintenance. Update the relevant Markdown and the main README with the result. For page or transport changes, advance the [comparison evidence](measurements/comparison-current.json). Keep local benchmarks, deployed page sizes and live transfer measurements labeled. For a changed working body, also update the saved local browser evidence and its argument in `check:measurements`.

For a live before-and-after, collect three own-site requests before deployment. After the improvement is active, recheck this site and all five existing 1KB Club peers from the same client, three fresh connections per site. Follow [Reproduce a new sample](COMPARISON.md#reproduce-a-new-sample). Publish the dated samples and comparison, regenerate both README chart images and the PNG, inspect the chart in light and dark mode, and run `npm run check:measurements`. Include the evidence and docs in the release or its verified deployment follow-up before reporting completion.

Keep earlier comparisons dated. If a peer fails, record its attempts in the new table. If the measurement host itself is unavailable, report the blocked recheck and keep the release follow-up open.

## Writing and charts

Lead with the result. Keep a detailed story in OPTIMIZATION.md and dated measurements in COMPARISON.md or the method notes. Use technical terms when they explain what changed. Keep dates and scope next to numbers; don't call an archived measurement current.

Give bars to meaningful comparisons. If one chart shows different tests, separate and label them. Keep rechecks and small changes in text, without dropping their evidence. Inspect both chart themes and make sure the text or alt text conveys the comparison. Documentation-only edits do not require touching the homepage or deploying it.
