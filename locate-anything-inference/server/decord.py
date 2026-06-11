class VideoReader:
    def __init__(self, *args, **kwargs):
        raise RuntimeError("decord is not installed on this Jetson; video input is unavailable")


def cpu(*args, **kwargs):
    return None
