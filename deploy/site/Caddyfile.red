# red.litteraturbanken.se: the AngularJS app's files (stage.sh build).
#
# Reached only from the webservers (lb-infra config/caddy/webservers/Caddyfile)
# through the edge-only ingress route littb-site-red.pub.lb.se, after the
# Authelia login there. Every other path (/api, /txt, /red, /bilder, /export,
# /release, /hitta) is handled there and never gets here.
{
	admin off
	auto_https off
	persist_config off
}

:{$PORT} {
	root * /srv/site

	# Single-page app: any path that is not a file gets index.html.
	handle {
		try_files {path} {path}/index.html /index.html
		file_server {
			precompressed gzip br
		}
	}
}
