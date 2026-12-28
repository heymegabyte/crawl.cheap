# Bound hosted parse request bodies

Apply the advertised upload size limit before buffering raw or multipart uploads. Keep the 50 MiB file limit and allow separate bounded multipart overhead. Reject oversized requests early without consuming their upload slot. Verify that both transports reject oversized declared bodies and that the same slot accepts a subsequent valid upload.
