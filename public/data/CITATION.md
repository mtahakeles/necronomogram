# Dataset Citation

## UCI Heart Disease (Cleveland)

Janosi, A., Steinbrunn, W., Pfisterer, M., & Detrano, R. (1988).
Heart Disease. UCI Machine Learning Repository.
https://doi.org/10.24432/C52P4X

## License

This dataset is licensed under the Creative Commons Attribution 4.0
International (CC BY 4.0) license:

https://creativecommons.org/licenses/by/4.0/

Under this license you are free to:

- Share — copy and redistribute the material in any medium or format for any
  purpose, even commercially.
- Adapt — remix, transform, and build upon the material for any purpose, even
  commercially.

The licensor cannot revoke these freedoms as long as you follow the license
terms.

Under the following terms:

- Attribution — You must give appropriate credit, provide a link to the
  license, and indicate if changes were made. You may do so in any reasonable
  manner, but not in any way that suggests the licensor endorses you or your
  use.
- No additional restrictions — You may not apply legal terms or technological
  measures that legally restrict others from doing anything the license
  permits.

No warranties are given. The license may not give you permissions necessary
for your intended use. For the full legal code, see:

https://creativecommons.org/licenses/by/4.0/legalcode

## Note on this file

`heart-cleveland.csv` was generated from the UCI "processed Cleveland" file by
`scripts/fetch-data.mjs` (columns renamed, a binary `disease` outcome column
added as `num > 0`). Missing values are kept as the character `?` and are
dropped later by the engine's complete-case filter.
