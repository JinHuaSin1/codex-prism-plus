// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Collections.Concurrent;

public static class PrismScene {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr FindWindow(string cls,string caption);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int w,int h,uint flags);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);

    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc,IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool GdiFlush();
    [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr dc,int[] info,uint usage,out IntPtr pixels,IntPtr section,uint offset);
    // Use one top-down DIB for both PrintWindow and the system JPEG encoder.
    sealed class Surface: IDisposable {
        public IntPtr DC=CreateCompatibleDC(IntPtr.Zero);
        public Bitmap Image;
        IntPtr bitmap,previous;
        public Surface(){
            IntPtr pixels;
            bitmap=CreateDIBSection(DC,new int[]{40,1280,-720,(32<<16)|1,0,0,0,0,0,0},0,out pixels,IntPtr.Zero,0);
            if(bitmap==IntPtr.Zero)throw new InvalidOperationException();
            previous=SelectObject(DC,bitmap);
            Image=new Bitmap(1280,720,5120,PixelFormat.Format32bppRgb,pixels);
        }
        public void Dispose(){
            Image.Dispose();SelectObject(DC,previous);DeleteObject(bitmap);DeleteDC(DC);
        }
    }
    static readonly string exe=Environment.GetEnvironmentVariable("PRISM_WE_EXE");
    static readonly string title="CodexPrismScene"+Guid.NewGuid().ToString("N");
    static volatile int rate=24;
    static volatile bool stop;
    static bool Official(int pid) {
        try {
            using(var p=Process.GetProcessById(pid))
                return String.Equals(p.MainModule.FileName,exe,StringComparison.OrdinalIgnoreCase);
        } catch { return false; }
    }
    static bool Running() {
        foreach(var p in Process.GetProcessesByName("wallpaper64"))
            using(p) if(Official(p.Id))return true;
        return false;
    }
    static bool Valid(IntPtr h) {
        int pid;
        return h!=IntPtr.Zero && FindWindow(null,title)==h &&
            GetWindowThreadProcessId(h,out pid)!=0 && Official(pid);
    }
    // Pin the verified process for the lifetime of this capture. Do not
    // enumerate process modules on every frame or trust a reused PID.
    sealed class SceneOwner : IDisposable {
        readonly Process owner;
        readonly int pid;
        readonly IntPtr window;
        public SceneOwner(IntPtr h) {
            window=h;
            if(GetWindowThreadProcessId(h,out pid)==0)throw new InvalidOperationException();
            owner=Process.GetProcessById(pid);
            try {
                var handle=owner.Handle;
                if(!String.Equals(owner.MainModule.FileName,exe,StringComparison.OrdinalIgnoreCase)||!Matches())
                    throw new InvalidOperationException();
            } catch {owner.Dispose();throw;}
        }
        public bool Matches() {
            int current;
            return GetWindowThreadProcessId(window,out current)!=0 && current==pid &&
                FindWindow(null,title)==window && !owner.HasExited;
        }
        public void Dispose(){owner.Dispose();}
    }
    static void Command(string args) {
        var info=new ProcessStartInfo(exe,"-control "+args);
        info.UseShellExecute=false; info.CreateNoWindow=true;
        using(var p=Process.Start(info)) if(!p.WaitForExit(8000))throw new TimeoutException();
    }
    static void Control(){
        try {
            string line;
            while((line=Console.ReadLine())!=null){
                int n;
                if(!int.TryParse(line,out n))break;
                rate=Math.Max(0,Math.Min(24,n));
            }
        } finally { stop=true; }
    }
    public static void Capture(){
        if(!Running())return;
        string project=Environment.GetEnvironmentVariable("PRISM_WE_PROJECT");
        if(!File.Exists(project)||project.Contains("\""))return;
        SetThreadDpiAwarenessContext(new IntPtr(-4));
        var control=new Thread(Control);control.IsBackground=true;control.Start();
        try{
            Command("openWallpaper -file \""+project+"\" -playInWindow "+title+" -width 1280 -height 720 -borderless true -x -20000 -y -20000");
            var h=IntPtr.Zero;
            for(int i=0;i<100&&!stop;i++){
                h=FindWindow(null,title);
                if(Valid(h))break;
                Thread.Sleep(80);
            }
            if(stop||!Valid(h)||!SetWindowPos(h,new IntPtr(1),-20000,-20000,0,0,0x11))return;
            for(int i=0;i<18&&!stop;i++)Thread.Sleep(100);
            var codec=Array.Find(ImageCodecInfo.GetImageEncoders(),c=>c.FormatID==ImageFormat.Jpeg.Guid);
            using(var owner=new SceneOwner(h))
            using(var first=new Surface())
            using(var second=new Surface())
            using(var free=new BlockingCollection<Surface>(2))
            using(var filled=new BlockingCollection<Surface>(2))
            using(var settings=new EncoderParameters(1))
            using(var data=new MemoryStream(256*1024))
            using(var output=new BinaryWriter(Console.OpenStandardOutput())){
                settings.Param[0]=new EncoderParameter(System.Drawing.Imaging.Encoder.Quality,84L);
                free.Add(first);free.Add(second);
                var encoder=new Thread(delegate(){
                    try{
                        foreach(var surface in filled.GetConsumingEnumerable()){
                            try{
                                data.SetLength(0);surface.Image.Save(data,codec,settings);
                                output.Write((int)data.Length);output.Write(data.GetBuffer(),0,(int)data.Length);
                                output.Flush();
                            } finally { free.Add(surface); }
                        }
                    }catch{stop=true;}
                });
                encoder.IsBackground=true;
                encoder.Start();
                try{
                    var clock=Stopwatch.StartNew(); double next=0;
                    while(!stop){
                        int fps=rate;
                        if(fps==0){Thread.Sleep(80);next=clock.Elapsed.TotalMilliseconds;continue;}
                        double delay=next-clock.Elapsed.TotalMilliseconds;
                        if(delay>1)Thread.Sleep((int)delay);
                        Surface surface;
                        if(stop||!owner.Matches())break;
                        if(!free.TryTake(out surface,100))continue;
                        if(!PrintWindow(h,surface.DC,2))break;
                        GdiFlush();filled.Add(surface);
                        next=Math.Max(next+1000.0/fps,clock.Elapsed.TotalMilliseconds);
                    }
                }finally{filled.CompleteAdding();encoder.Join();}
            }
        }finally{
            for(int i=0;i<2&&Running();i++){
                Command("closeWallpaper -location "+title);
                Thread.Sleep(350);
                if(!Valid(FindWindow(null,title)))break;
            }
        }
    }
    public static void Thumbnails(){
        string line;
        while((line=Console.ReadLine())!=null){
            try{
                string path=Encoding.UTF8.GetString(Convert.FromBase64String(line));
                using(var img=Image.FromFile(path))
                using(var bmp=new Bitmap(192,108))
                using(var g=Graphics.FromImage(bmp))
                using(var ms=new MemoryStream()){
                    float scale=Math.Max(192f/img.Width,108f/img.Height);
                    float w=img.Width*scale,h=img.Height*scale;
                    g.DrawImage(img,(192-w)/2,(108-h)/2,w,h);
                    bmp.Save(ms,ImageFormat.Jpeg);
                    Console.WriteLine(Convert.ToBase64String(ms.GetBuffer(),0,(int)ms.Length));
                }
            }catch{Console.WriteLine("");}
        }
    }
}
