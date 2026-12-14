<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/philtzjp/.github/main/images/philtz-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/philtzjp/.github/main/images/philtz-light.png">
  <img src="https://raw.githubusercontent.com/philtzjp/.github/main/images/philtz-outline.png" width="96" alt="Philtz">
</picture>

# .github

The organization-wide defaults for Philtz repositories on GitHub.<br>
<sub>Philtz の GitHub のリポジトリに共通する既定の設定を置くリポジトリです。</sub>

## Contents

- `conventions.yml`: the rules for issue, pull request, and commit message formats, checked by philtz-organizer-bot and the commit-msg hook.
- `.github/workflows/`: reusable workflows called from each repository, such as `ts-ci.yml`, `rust-ci.yml`, `swift-ci.yml`, `xcode-cloud.yml`, and `container-digest-bump.yml`.
- `.github/actions/`: composite actions shared by those workflows.
- `.github/ISSUE_TEMPLATE/` and `.github/PULL_REQUEST_TEMPLATE.md`: the default templates for repositories without their own.
- `profile/README.md` and `images/`: the organization profile shown on https://github.com/philtzjp.

## License

[MIT](LICENSE)
