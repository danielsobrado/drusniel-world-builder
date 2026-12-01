# Seconds since the last real keyboard or mouse input on this PC.
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class Idle { [StructLayout(LayoutKind.Sequential)] struct L { public uint cb; public uint t; } [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref L l); public static uint Seconds() { var l = new L(); l.cb = (uint)Marshal.SizeOf(typeof(L)); GetLastInputInfo(ref l); return ((uint)Environment.TickCount - l.t) / 1000; } }'
[Idle]::Seconds()
