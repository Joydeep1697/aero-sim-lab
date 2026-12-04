"""Test stand-in for CadQuery: lets the generated CAD scripts run without the real (large) package.
Every Workplane call returns the workplane and is recorded; Assembly.save writes a small STEP-like file.
The real CadQuery is still needed to make real geometry."""
CALLS = []


class Workplane:
    def __init__(self, *args, **kwargs):
        CALLS.append(("Workplane", args))

    def __getattr__(self, name):
        def method(*args, **kwargs):
            CALLS.append((name, args))
            return self
        return method

    def val(self):
        return self

    def vals(self):
        return [self]


class Color:
    def __init__(self, *args):
        assert all(0 <= a <= 1 for a in args), args
        self.rgba = args


class Assembly:
    def __init__(self, name=None):
        self.name = name
        self.children = []

    def add(self, obj, name=None, color=None):
        assert isinstance(obj, Workplane), type(obj)
        assert name and name not in [c[0] for c in self.children], name
        self.children.append((name, obj))
        return self

    def save(self, path):
        assert path.endswith(".step"), path
        with open(path, "w") as f:
            f.write("ISO-10303-21;\n/* stub: %d parts: %s */\nEND-ISO-10303-21;\n" % (len(self.children), ", ".join(c[0] for c in self.children)))
