# Split-state test inputs

These fixed copies let the comparison checker exercise all four representations
independently of the current build. The December encoding replays also use
this copy of the original 1,040-byte HTML. They do not assert deployment,
network verification or a new transport measurement. The test constructs and
discards all future-looking deployment records and hashes in a temporary Git
repository.
