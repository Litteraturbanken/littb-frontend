# litteraturbanken.se: the AngularJS app (dist/) in a Caddy image.
# Deploy with deploy/site/release.sh live (release.sh does), which builds the
# image and passes it by digest.
#
# Public traffic: lb-loadbalancer -> webservers (lb-infra
#   config/caddy/webservers/Caddyfile: routing, rate limits, edge key)
#   -> ingress littb-site-live.pub.lb.se (edge-only) -> this task.

variable "image" {
  type        = string
  description = "registry.service.consul:5000/littb-site-live@sha256:..."
}

variable "site_sha256" {
  type        = string
  default     = ""
  description = "Content hash of dist/ baked into the image."
}

variable "git_sha" {
  type        = string
  default     = ""
  description = "littb commit the build came from."
}

job "littb-site-live" {
  datacenters = ["local"]
  type        = "service"

  meta {
    site_sha256 = var.site_sha256
    git_sha     = var.git_sha
  }

  group "web" {
    count = 2

    constraint {
      distinct_hosts = true
    }

    update {
      max_parallel     = 1
      health_check     = "checks"
      min_healthy_time = "10s"
      healthy_deadline = "3m"
      auto_revert      = true
    }

    restart {
      attempts = 3
      interval = "5m"
      delay    = "15s"
      mode     = "fail"
    }

    network {
      mode = "host"
      port "http" {}
    }

    task "caddy" {
      driver         = "docker"
      shutdown_delay = "5s"

      env {
        PORT = "${NOMAD_PORT_http}"
      }

      config {
        image           = var.image
        network_mode    = "host"
        readonly_rootfs = true
        mount {
          type   = "tmpfs"
          target = "/data"
          tmpfs_options { size = 1048576 }
        }
        mount {
          type   = "tmpfs"
          target = "/config"
          tmpfs_options { size = 1048576 }
        }
      }

      resources {
        cpu        = 100
        memory     = 64
        memory_max = 192
      }

      service {
        name         = "littb-site-live"
        address_mode = "host"
        port         = "http"
        provider     = "consul"
        tags = [
          "caddy-host=littb-site-live.pub.lb.se",
          "caddy-ingress=public",
          "caddy-https=on",
          "caddy-edge-only=on",
        ]

        check {
          name     = "index"
          type     = "http"
          path     = "/index.html"
          interval = "30s"
          timeout  = "5s"
        }
      }
    }
  }
}
