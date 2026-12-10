#!/usr/bin/env bash
set -euo pipefail

: "${NOTEX_RELEASE_VERSION:?}"
: "${NOTEX_RELEASE_ARTIFACT_SUFFIX:?}"
: "${NOTEX_UPDATE_S3_URI:?Set NOTEX_UPDATE_S3_URI in desktop-production}"
: "${NOTEX_UPDATE_URL:?Set NOTEX_UPDATE_URL in desktop-production}"
: "${AWS_REGION:?Set AWS_REGION in desktop-production}"
: "${AWS_ACCESS_KEY_ID:?Set AWS_ACCESS_KEY_ID in desktop-production}"
: "${AWS_SECRET_ACCESS_KEY:?Set AWS_SECRET_ACCESS_KEY in desktop-production}"
export AWS_DEFAULT_REGION="$AWS_REGION" AWS_PAGER=

dir=${1:?Pass the release output directory}
app_name=$(node -p "require('./apps/desktop/src/shared/branding.json').APP_NAME")
base="$app_name-$NOTEX_RELEASE_VERSION-universal-$NOTEX_RELEASE_ARTIFACT_SUFFIX"
manifest="$dir/latest-mac.yml"
zip="$base.zip"
dmg="$base.dmg"

if [[ ! "$NOTEX_UPDATE_S3_URI" =~ ^s3://([a-z0-9][a-z0-9.-]*)/([a-zA-Z0-9_/-]+)$ ]]; then
  echo 'NOTEX_UPDATE_S3_URI must name an S3 bucket and a dedicated prefix.' >&2
  exit 1
fi
bucket=${BASH_REMATCH[1]}
prefix=${BASH_REMATCH[2]%/}
if [[ -z "$prefix" || "$prefix" == /* || "$prefix" == *//* ]]; then
  echo 'Use a nonempty S3 key prefix without empty path segments.' >&2
  exit 1
fi
key="$prefix/latest-mac.yml"

node --input-type=module - "$NOTEX_UPDATE_URL" <<'JS'
const url = new URL(process.argv[2]);
if (url.protocol !== 'https:' || !url.pathname.endsWith('/') ||
    url.username || url.password || url.search || url.hash) {
  throw new Error('NOTEX_UPDATE_URL must be an HTTPS directory URL ending in /.');
}
JS

test -s "$dir/$zip"
test -s "$dir/$dmg"
ruby -ryaml -rdigest -rbase64 - "$manifest" "$NOTEX_RELEASE_VERSION" "$dir" "$zip" "$dmg" <<'RUBY'
manifest, version, dir, *expected = ARGV
update = YAML.safe_load(File.read(manifest))
abort 'Unexpected desktop manifest version' unless update.fetch('version') == version
files = update.fetch('files')
paths = files.map { |file| file.fetch('url') }
abort 'Unexpected artifacts in desktop manifest' unless paths.include?(expected.first) && (paths - expected).empty?
files.each do |file|
  path = File.join(dir, file.fetch('url'))
  sha512 = Base64.strict_encode64(Digest::SHA512.file(path).digest)
  unless file.fetch('sha512') == sha512 && file.fetch('size') == File.size(path)
    abort "Manifest does not match #{path}"
  end
end
RUBY

scratch=$(mktemp -d)
trap 'rm -f -- "$scratch/current.yml" "$scratch/aws.err"; rmdir -- "$scratch"' EXIT

# Read the origin directly; a CDN may still be serving an earlier manifest.
if etag=$(aws s3api get-object --bucket "$bucket" --key "$key" \
  --query ETag --output text "$scratch/current.yml" 2>"$scratch/aws.err"); then
  ruby -ryaml - "$scratch/current.yml" "$NOTEX_RELEASE_VERSION" <<'RUBY'
require 'rubygems/version'
current = YAML.safe_load(File.read(ARGV[0])).fetch('version')
abort 'Invalid version in the published manifest' unless /\A(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\z/.match?(current)
if Gem::Version.new(ARGV[1]) <= Gem::Version.new(current)
  abort "Not replacing published version #{current} with #{ARGV[1]}. Start a new workflow run to publish a new version."
end
RUBY
  condition=(--if-match "$etag")
elif grep -Fq '(NoSuchKey)' "$scratch/aws.err"; then
  condition=(--if-none-match '*')
else
  cat "$scratch/aws.err" >&2
  exit 1
fi

for asset in "$zip" "$dmg" "$zip.blockmap" "$dmg.blockmap"; do
  if [[ ! -f "$dir/$asset" ]]; then continue; fi
  aws s3 cp --only-show-errors --cache-control 'public, max-age=31536000, immutable' \
    "$dir/$asset" "s3://$bucket/$prefix/$asset"
  curl --silent --show-error --fail --head --retry 3 --max-time 60 --output /dev/null \
    "$NOTEX_UPDATE_URL$asset"
done

# Publishing this last makes the version visible only once its downloads exist.
aws s3api put-object --bucket "$bucket" --key "$key" --body "$manifest" \
  --content-type application/yaml --cache-control 'no-store' "${condition[@]}" >/dev/null
curl --silent --show-error --fail --retry 3 --max-time 60 \
  "$NOTEX_UPDATE_URL/latest-mac.yml" | cmp "$manifest" -
printf 'Published macOS update %s (%s%s)\n' "$NOTEX_RELEASE_VERSION" "$NOTEX_UPDATE_URL" "$dmg"
