# Litteraturbanken staging Nuxt frontend.
#
# Deploy an image resolved from the exact Git commit SHA to its registry digest via:
#
#   scripts/deploy-stage.sh
#
# Public route:
#   https://lb-frontend.pub.lb.se

variable "datacenters" {
  type    = list(string)
  default = ["local"]
}

variable "image" {
  type = string
}

variable "git_sha" {
  type = string
}

variable "image_digest" {
  type = string
}

variable "jobspec_blob_sha256" {
  type = string

  validation {
    condition     = strlen(var.jobspec_blob_sha256) == 64 && replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(var.jobspec_blob_sha256, "0", ""), "1", ""), "2", ""), "3", ""), "4", ""), "5", ""), "6", ""), "7", ""), "8", ""), "9", ""), "a", ""), "b", ""), "c", ""), "d", ""), "e", ""), "f", "") == ""
    error_message = "The jobspec_blob_sha256 value must be a lowercase SHA-256."
  }
}

variable "caddy_host" {
  type    = string
  default = "lb-frontend.pub.lb.se"
}

variable "http_port" {
  type    = number
  default = 3020
}

job "lb-frontend-stage" {
  type        = "service"
  datacenters = var.datacenters

  meta {
    git_sha              = var.git_sha
    image_digest         = var.image_digest
    jobspec_blob_sha256  = var.jobspec_blob_sha256
  }

  group "frontend" {
    count          = 1
    shutdown_delay = "15s"

    constraint {
      attribute = "${attr.cpu.arch}"
      value     = "amd64"
    }

    update {
      max_parallel      = 1
      health_check      = "checks"
      min_healthy_time  = "10s"
      healthy_deadline  = "5m"
      progress_deadline = "10m"
      auto_revert       = true
    }

    reschedule {
      attempts       = 3
      interval       = "1h"
      delay          = "30s"
      delay_function = "exponential"
      max_delay      = "5m"
      unlimited      = false
    }

    network {
      mode = "host"

      port "http" {
        static = var.http_port
      }

      # The content task listens on 127.0.0.1 only; Nomad just reserves the
      # port number.
      port "content" {}
    }

    # Reader content (/red, /bilder, /txt, /export/faksimil) is read from the
    # cluster-wide host volumes, so the frontend never fetches it back through
    # red.litteraturbanken.se and the public edge.
    volume "nfs" {
      type      = "host"
      source    = "nfs"
      read_only = true
    }

    volume "littbox" {
      type      = "host"
      source    = "littbox"
      read_only = true
    }

    service {
      name     = "lb-frontend-stage"
      provider = "consul"
      port     = "http"
      address  = "${meta.bind_ip}"

      tags = [
        "lb-frontend",
        "stage",
        "caddy-host=${var.caddy_host}",
        "caddy-ingress=public",
        "caddy-https=on",
        "caddy-lb-try-duration=5s",
        "caddy-lb-try-interval=250ms",
        # Only the lb-infra webservers (with their rate limits) may call
        # lb-frontend.pub.lb.se; direct requests get 403. lb-infra:
        # docs/runbooks/ingress-edge-only.md.
        "caddy-edge-only=on",
      ]

      check {
        name     = "http"
        type     = "http"
        path     = "/_deployment"
        method   = "GET"
        interval = "5s"
        timeout  = "3s"
      }

      check_restart {
        limit           = 3
        grace           = "2m"
        ignore_warnings = false
      }
    }

    restart {
      attempts = 3
      interval = "30m"
      delay    = "15s"
      mode     = "fail"
    }

    task "frontend" {
      driver = "docker"

      secret "runtime" {
        provider = "nomad"
        path     = "nomad/jobs/lb-frontend-stage/frontend/frontend"

        config {
          namespace = "default"
        }
      }

      env {
        STAGE_COMPONENT                         = "frontend"
        GIT_SHA                                 = var.git_sha
        IMAGE_DIGEST                            = var.image_digest
        IMAGE_REF                               = var.image
        NUXT_DEPLOYMENT_GIT_SHA                 = var.git_sha
        NUXT_DEPLOYMENT_IMAGE_DIGEST            = var.image_digest
        NUXT_DEPLOYMENT_ENVIRONMENT             = "staging"
        NUXT_PUBLIC_OBSERVABILITY_ENVIRONMENT   = "stage"
        NUXT_PUBLIC_OBSERVABILITY_GIT_SHA       = var.git_sha
        NUXT_PUBLIC_READER_DICTIONARY_MODE      = "embed"
        NUXT_PUBLIC_SVENSKA_READER_EMBED_ORIGIN = "https://stage.svenska.se"
        NUXT_OBSERVABILITY_ALLOWED_ORIGINS      = "https://stage.litteraturbanken.se,https://lb-frontend.pub.lb.se,https://red.litteraturbanken.se"
        NUXT_OBSERVABILITY_HMAC_SECRET          = "${secret.runtime.observability_hmac_secret}"
        # The backend runs two replicas. http://<service>.internal is the Caddy on
        # this node (lb-infra jobs/internal-proxy.nomad), which follows them in
        # Consul and retries on the other one when a connection fails.
        NUXT_API_BASE                           = "http://lb-backend-stage.internal/v2"
        NUXT_LIBRARY_API_BASE                   = "http://lb-backend-stage.internal"
        NUXT_CONTENT_BASE                       = "http://127.0.0.1:${NOMAD_PORT_content}"
        PUBLIC_RESOURCE_ORIGIN                  = "https://stage.litteraturbanken.se"
      }

      config {
        image        = var.image
        force_pull   = true
        network_mode = "host"
        ports        = ["http"]
        entrypoint   = ["/bin/sh", "-ec"]
        args = [<<-EOT
          git_sha_value="$GIT_SHA"
          git_sha_length="$(printf '%s' "$git_sha_value" | wc -c | tr -d '[:space:]')"
          if [ "$git_sha_length" -ne 40 ]; then
            echo "invalid GIT_SHA" >&2
            exit 1
          fi
          case "$git_sha_value" in
            *[!0-9a-f]*)
              echo "invalid GIT_SHA" >&2
              exit 1
              ;;
          esac
          image_digest_value="$IMAGE_DIGEST"
          image_digest_length="$(printf '%s' "$image_digest_value" | wc -c | tr -d '[:space:]')"
          if [ "$image_digest_length" -ne 71 ]; then
            echo "invalid IMAGE_DIGEST" >&2
            exit 1
          fi
          case "$image_digest_value" in
            sha256:*) image_digest_hex="$(printf '%s' "$image_digest_value" | cut -c8-)" ;;
            *)
              echo "invalid IMAGE_DIGEST" >&2
              exit 1
              ;;
          esac
          case "$image_digest_hex" in
            *[!0-9a-f]*)
              echo "invalid IMAGE_DIGEST" >&2
              exit 1
              ;;
          esac
          if [ -z "$IMAGE_REF" ]; then
            echo "missing IMAGE_REF" >&2
            exit 1
          fi
          case "$IMAGE_REF" in
            *@"$image_digest_value") ;;
            *)
              echo "IMAGE_REF must be digest-qualified and match IMAGE_DIGEST" >&2
              exit 1
              ;;
          esac
          if [ -z "$NOMAD_PORT_content" ] || [ "$NUXT_CONTENT_BASE" != "http://127.0.0.1:$NOMAD_PORT_content" ]; then
            echo "invalid NUXT_CONTENT_BASE" >&2
            exit 1
          fi
          if [ "$PUBLIC_RESOURCE_ORIGIN" != "https://stage.litteraturbanken.se" ]; then
            echo "invalid PUBLIC_RESOURCE_ORIGIN" >&2
            exit 1
          fi
          export HOST=0.0.0.0 PORT="$NOMAD_PORT_http"
          exec node .output/server/index.mjs
        EOT
        ]
      }

      resources {
        cpu    = 500
        memory = 768
      }
    }

    # Serves reader content to the frontend task on 127.0.0.1. The handlers
    # match the stage.litteraturbanken.se vhost in lb-infra
    # config/caddy/webservers/Caddyfile, which uses the same /mnt/nfs/lb and
    # /mnt/littbox paths; keep them in step. EPUB and R2 PDF exports are not
    # served here: the webservers answer those before a request reaches Nuxt.
    task "content" {
      driver = "docker"
      user   = "65534"

      lifecycle {
        hook    = "prestart"
        sidecar = true
      }

      volume_mount {
        volume      = "nfs"
        destination = "/mnt/nfs"
        read_only   = true
      }

      volume_mount {
        volume      = "littbox"
        destination = "/mnt/littbox"
        read_only   = true
      }

      config {
        image        = "caddy@sha256:ce773ec7a742ce15ee6bf2bb5f65882b9e2a4487b10733e6f1484f86e6b5d8bc"
        network_mode = "host"
        command      = "/usr/bin/caddy"
        args         = ["run", "--config", "/local/Caddyfile", "--adapter", "caddyfile"]
      }

      template {
        destination = "local/Caddyfile"
        data        = <<-CADDY
          {
            admin off
            persist_config off
            auto_https off
          }

          http://:{{ env "NOMAD_PORT_content" }} {
            bind 127.0.0.1

            handle /txt/* {
              root * /mnt/littbox
              header Cache-Control "no-store"
              header Cache-Control "no-cache" {
                match status 2xx 3xx
              }
              try_files red/{path} red_live/{path} =404
              file_server
            }
            handle /export/faksimil/* {
              root * /mnt/littbox
              try_files red{path} red_live{path} =404
              file_server
            }
            handle /red/om/start/startsida-ny.html {
              root * /mnt/nfs/lb/pub
              header Cache-Control "no-store, no-cache, must-revalidate, max-age=0"
              try_files /red{path} /live{path}
              file_server
            }
            handle /red/* {
              root * /mnt/nfs/lb/pub
              try_files /red{path} /live{path}
              file_server {
                precompressed gzip br
              }
            }
            handle /bilder/* {
              root * /mnt/nfs/lb/pub
              uri replace /bilder /red/bilder
              try_files /red{path} /live{path}
              file_server {
                precompressed gzip br
              }
            }
            handle {
              respond 404
            }
          }
        CADDY
      }

      resources {
        cpu    = 100
        memory = 64
      }
    }
  }
}
