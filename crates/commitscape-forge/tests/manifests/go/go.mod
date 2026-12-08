// The acme service.
module github.com/acme/service

go 1.22

toolchain go1.22.5

require github.com/pkg/errors v0.9.1

require (
	github.com/golang/protobuf v1.5.4
	github.com/spf13/cobra v1.8.1
	github.com/acme/forked v1.0.0
	github.com/inconshreveable/mousetrap v1.1.0 // indirect
	golang.org/x/sys v0.27.0 // indirect
)

replace github.com/acme/forked => ../forked

replace (
	github.com/old/thing v1.0.0 => github.com/new/thing v1.1.0
)
