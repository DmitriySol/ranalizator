import tkinter as tk
from tkinter import ttk, filedialog, messagebox, scrolledtext
import cv2
import numpy as np
from PIL import Image, ImageTk, ImageDraw, ImageFont, ImageEnhance
import os
import math
from enum import Enum
import json
from datetime import datetime
import csv

SUPPORTED_FORMATS = [
    ("Все изображения", "*.bmp;*.jpeg;*.jpg;*.png;*.webp;*.tiff;*.tif"),
    ("Все файлы", "*.*")
]

class ThemeMode(Enum):
    LIGHT = "light"
    DARK = "dark"

class WoundType(Enum):
    ABRASION = "Ссадина"
    LACERATION = "Рваная рана"
    INCISION = "Резаная рана"
    PUNCTURE = "Колотая рана"
    BURN = "Ожог"
    ULCER = "Язва"
    OTHER = "Другое"

class ImageProcessor:
    @staticmethod
    def adjust_brightness(image, factor):
        enhancer = ImageEnhance.Brightness(image)
        return enhancer.enhance(factor)

    @staticmethod
    def adjust_contrast(image, factor):
        enhancer = ImageEnhance.Contrast(image)
        return enhancer.enhance(factor)

    @staticmethod
    def rotate_image(image, degrees):
        return image.rotate(degrees, expand=True)

    @staticmethod
    def flip_image(image, mode):
        if mode == 'horizontal':
            return image.transpose(Image.FLIP_LEFT_RIGHT)
        elif mode == 'vertical':
            return image.transpose(Image.FLIP_TOP_BOTTOM)
        return image

class WoundAnalyzerApp:
    def __init__(self, root):
        self.root = root
        self.setup_window()
        self.init_variables()
        self.setup_theme()
        self.create_widgets()
        self.bind_events()
        self.setup_image_processing()

    def setup_window(self):
        self.root.title("Ранализатор - Desktop (Python/OpenCV)")
        self.root.geometry("1400x900")
        self.root.minsize(800, 600)
        self.root.grid_rowconfigure(0, weight=1)
        self.root.grid_columnconfigure(0, weight=1)

    def init_variables(self):
        self.theme_mode = ThemeMode.LIGHT
        self.theme_var = tk.StringVar(value=self.theme_mode.value)
        self.image_path = ""
        self.pil_image = None
        self.original_image = None
        self.cv_image = None
        self.display_image = None
        self.zoom = 1.0
        self.handle_radius = 8
        self.selected_point = None
        self.dragging = False
        self.original_drawing_coords = []
        self.original_reference_points = []
        self.measuring_reference = False
        self.image_canvas_id = None
        self.area_overlay_tk = None
        self.brightness = tk.DoubleVar(value=1.0)
        self.contrast = tk.DoubleVar(value=1.0)
        self.rotation = tk.IntVar(value=0)
        self.reference_length_pixels = tk.DoubleVar(value=0.0)
        self.reference_length_cm = tk.DoubleVar(value=1.0)
        self.depth_cm = tk.DoubleVar(value=0.0)
        self.wound_type = tk.StringVar(value=WoundType.OTHER.value)
        self.patient_var = tk.StringVar(value="")
        self.result_area = tk.StringVar(value="")
        self.result_volume = tk.StringVar(value="")
        self.result_type = tk.StringVar(value="")
        self.manual_mode = tk.BooleanVar(value=True)
        self.auto_sensitivity = tk.DoubleVar(value=0.6)
        self.status_var = tk.StringVar(value="Готов к работе")
        self.last_area_cm2 = None
        self.last_volume_cm3 = None
        self.units_var = tk.StringVar(value="cm")
        self.precision_var = tk.IntVar(value=2)
        self.history = []
        self.history_file = "wound_history.json"
        self.load_history()

    def setup_image_processing(self):
        self.image_processor = ImageProcessor()

    def setup_theme(self):
        self.style = ttk.Style()
        self.themes = {
            ThemeMode.LIGHT: {
                'bg': '#f5f5f5', 'fg': '#333333', 'canvas': '#ffffff',
                'accent': '#4CAF50', 'secondary': '#2196F3',
                'draw_color': '#FF0000', 'reference_color': '#0000FF'
            },
            ThemeMode.DARK: {
                'bg': '#2d2d2d', 'fg': '#e0e0e0', 'canvas': '#1e1e1e',
                'accent': '#388E3C', 'secondary': '#1976D2',
                'draw_color': '#FF5555', 'reference_color': '#5555FF'
            }
        }
        self.apply_theme()

    def apply_theme(self):
        theme = self.themes[self.theme_mode]
        self.style.theme_use('clam')
        self.root.config(bg=theme['bg'])
        self.style.configure('.', background=theme['bg'], foreground=theme['fg'])
        self.style.configure('TFrame', background=theme['bg'])
        self.style.configure('TLabel', background=theme['bg'], foreground=theme['fg'])
        self.style.configure('TButton', background=theme['bg'])
        if hasattr(self, 'canvas'):
            self.canvas.config(bg=theme['canvas'])

    def create_widgets(self):
        self.main_container = ttk.Frame(self.root)
        self.main_container.grid(row=0, column=0, sticky="nsew", padx=10, pady=10)
        self.main_container.grid_rowconfigure(0, weight=1)
        self.main_container.grid_columnconfigure(0, weight=3)
        self.main_container.grid_columnconfigure(1, weight=1)

        self.left_frame = ttk.Frame(self.main_container)
        self.left_frame.grid(row=0, column=0, sticky="nsew", padx=(0, 10))
        self.right_frame = ttk.Frame(self.main_container, width=350)
        self.right_frame.grid(row=0, column=1, sticky="nsew")

        self.left_frame.grid_rowconfigure(1, weight=1)
        self.left_frame.grid_columnconfigure(0, weight=1)

        # Toolbar
        tool_frame = ttk.Frame(self.left_frame)
        tool_frame.grid(row=0, column=0, sticky="ew", pady=(0, 5))
        ttk.Button(tool_frame, text="Открыть", command=self.load_image).pack(side=tk.LEFT)
        ttk.Button(tool_frame, text="Сохранить", command=self.save_image).pack(side=tk.LEFT)
        ttk.Button(tool_frame, text="🔍+", command=lambda: self.zoom_image(1.2)).pack(side=tk.LEFT)
        ttk.Button(tool_frame, text="🔍-", command=lambda: self.zoom_image(0.8)).pack(side=tk.LEFT)
        ttk.Button(tool_frame, text="↻ 90°", command=lambda: self.rotate_image(90)).pack(side=tk.LEFT)
        
        # Canvas
        self.canvas = tk.Canvas(self.left_frame, bg=self.themes[self.theme_mode]['canvas'])
        self.canvas.grid(row=1, column=0, sticky="nsew")

        # Control Panel
        self.notebook = ttk.Notebook(self.right_frame)
        self.notebook.pack(fill=tk.BOTH, expand=True)

        meas_frame = ttk.Frame(self.notebook)
        self.notebook.add(meas_frame, text="Измерение")
        
        # Mode
        mode_lf = ttk.LabelFrame(meas_frame, text="Режим измерения")
        mode_lf.pack(fill=tk.X, padx=5, pady=5)
        ttk.Radiobutton(mode_lf, text="Ручной", variable=self.manual_mode, value=True).pack(anchor=tk.W)
        ttk.Radiobutton(mode_lf, text="Автоматический (OpenCV)", variable=self.manual_mode, value=False).pack(anchor=tk.W)
        
        # Auto detect
        auto_lf = ttk.LabelFrame(meas_frame, text="Автоопределение")
        auto_lf.pack(fill=tk.X, padx=5, pady=5)
        ttk.Label(auto_lf, text="Чувствительность:").pack(anchor=tk.W)
        ttk.Scale(auto_lf, from_=0.2, to=1.0, variable=self.auto_sensitivity).pack(fill=tk.X)
        ttk.Button(auto_lf, text="🔍 Автоопределение раны", command=self.run_auto_detect).pack(fill=tk.X, pady=5)

        # Ref
        ref_lf = ttk.LabelFrame(meas_frame, text="Эталон измерения")
        ref_lf.pack(fill=tk.X, padx=5, pady=5)
        ttk.Entry(ref_lf, textvariable=self.reference_length_cm).pack(fill=tk.X)
        ttk.Button(ref_lf, text="Установить эталон", command=self.start_reference_measurement).pack(fill=tk.X)

        # Measure
        btn_f = ttk.Frame(meas_frame)
        btn_f.pack(fill=tk.X, padx=5, pady=5)
        ttk.Button(btn_f, text="Измерить площадь", command=self.measure_area).pack(fill=tk.X)
        ttk.Button(btn_f, text="Сбросить", command=self.reset_measurements).pack(fill=tk.X)

        # Results
        res_lf = ttk.LabelFrame(meas_frame, text="Результаты")
        res_lf.pack(fill=tk.X, padx=5, pady=5)
        ttk.Label(res_lf, textvariable=self.result_area, font=('Arial', 12, 'bold')).pack(anchor=tk.W)

        # Status
        self.status_bar = ttk.Label(self.root, textvariable=self.status_var, padding=5)
        self.status_bar.grid(row=1, column=0, sticky="ew")

    def bind_events(self):
        self.canvas.bind("<ButtonPress-1>", self.on_mouse_press)
        self.canvas.bind("<B1-Motion>", self.on_mouse_drag)
        self.canvas.bind("<ButtonRelease-1>", self.on_mouse_release)
        self.canvas.bind("<Button-3>", self.on_right_click)

    def load_image(self):
        path = filedialog.askopenfilename(filetypes=SUPPORTED_FORMATS)
        if path:
            self.cv_image = cv2.imread(path)
            self.cv_image = cv2.cvtColor(self.cv_image, cv2.COLOR_BGR2RGB)
            self.pil_image = Image.fromarray(self.cv_image)
            self.original_image = self.pil_image.copy()
            self.image_path = path
            self.reset_measurements()
            self.fit_zoom()
            self.render()

    def run_auto_detect(self):
        if self.cv_image is None: return
        self.status_var.set("Анализ изображения...")
        self.root.update()

        # Simple color based segmentation for python
        hsv = cv2.cvtColor(self.cv_image, cv2.COLOR_RGB2HSV)
        
        sens = self.auto_sensitivity.get()
        sat_min = max(20, int(60 - sens * 40))
        val_min = max(20, int(40 - sens * 20))
        hue_range = int(10 + sens * 20)

        # Red/Pink ranges
        lower1 = np.array([0, sat_min, val_min])
        upper1 = np.array([hue_range, 255, 255])
        lower2 = np.array([180 - hue_range, sat_min, val_min])
        upper2 = np.array([180, 255, 255])

        mask = cv2.inRange(hsv, lower1, upper1) | cv2.inRange(hsv, lower2, upper2)

        # Morph
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)

        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            self.status_var.set("Рана не найдена")
            return
            
        best = max(contours, key=cv2.contourArea)
        if cv2.contourArea(best) < 100:
            self.status_var.set("Рана не найдена")
            return

        epsilon = max(1.5, 0.005 * cv2.arcLength(best, True))
        approx = cv2.approxPolyDP(best, epsilon, True)

        self.original_drawing_coords = [(pt[0][0], pt[0][1]) for pt in approx]
        self.render()
        self.status_var.set(f"Найдено {len(self.original_drawing_coords)} точек")

    def save_image(self):
        pass # Implemented in web version

    def zoom_image(self, factor):
        self.zoom *= factor
        self.render()

    def rotate_image(self, deg):
        if self.pil_image:
            self.pil_image = self.pil_image.rotate(deg, expand=True)
            self.cv_image = np.array(self.pil_image)
            self.reset_measurements()
            self.render()

    def fit_zoom(self):
        self.root.update()
        cw = self.canvas.winfo_width()
        ch = self.canvas.winfo_height()
        if cw > 1 and self.pil_image:
            self.zoom = min(cw / self.pil_image.width, ch / self.pil_image.height)

    def render(self):
        if not self.pil_image: return
        w = int(self.pil_image.width * self.zoom)
        h = int(self.pil_image.height * self.zoom)
        img = self.pil_image.resize((w, h), Image.LANCZOS)
        self.display_image = ImageTk.PhotoImage(img)
        self.canvas.delete("all")
        self.canvas.create_image(0, 0, anchor=tk.NW, image=self.display_image)
        self.draw_overlays()

    def draw_overlays(self):
        theme = self.themes[self.theme_mode]
        for ox, oy in self.original_reference_points:
            x, y = ox * self.zoom, oy * self.zoom
            self.canvas.create_oval(x-5, y-5, x+5, y+5, fill=theme['reference_color'])
        if len(self.original_reference_points) == 2:
            p1, p2 = self.original_reference_points
            self.canvas.create_line(p1[0]*self.zoom, p1[1]*self.zoom, p2[0]*self.zoom, p2[1]*self.zoom, fill=theme['reference_color'], dash=(4,4))
            
        pts = [(x*self.zoom, y*self.zoom) for x, y in self.original_drawing_coords]
        if len(pts) > 2:
            self.canvas.create_polygon(pts, outline=theme['draw_color'], fill='', width=2)
        for x, y in pts:
            self.canvas.create_oval(x-4, y-4, x+4, y+4, fill=theme['draw_color'])

    def on_mouse_press(self, event):
        if not self.pil_image: return
        ox, oy = event.x / self.zoom, event.y / self.zoom
        
        if self.measuring_reference:
            self.original_reference_points.append((ox, oy))
            if len(self.original_reference_points) == 2:
                d = math.hypot(self.original_reference_points[0][0] - ox, self.original_reference_points[0][1] - oy)
                self.reference_length_pixels.set(d)
                self.measuring_reference = False
            self.render()
            return
            
        # find handle
        for i, (px, py) in enumerate(self.original_drawing_coords):
            if math.hypot(px - ox, py - oy) * self.zoom <= 10:
                self.selected_point = i
                self.dragging = True
                return
                
        if self.manual_mode.get():
            self.original_drawing_coords.append((ox, oy))
            self.render()

    def on_mouse_drag(self, event):
        if self.dragging and self.selected_point is not None:
            self.original_drawing_coords[self.selected_point] = (event.x / self.zoom, event.y / self.zoom)
            self.render()

    def on_mouse_release(self, event):
        self.dragging = False
        self.selected_point = None

    def on_right_click(self, event):
        ox, oy = event.x / self.zoom, event.y / self.zoom
        for i, (px, py) in enumerate(self.original_drawing_coords):
            if math.hypot(px - ox, py - oy) * self.zoom <= 10:
                self.original_drawing_coords.pop(i)
                self.render()
                return

    def start_reference_measurement(self):
        self.measuring_reference = True
        self.original_reference_points = []
        self.reference_length_pixels.set(0)

    def measure_area(self):
        if len(self.original_drawing_coords) < 3: return
        if self.reference_length_pixels.get() <= 0: return
        
        area = 0.0
        n = len(self.original_drawing_coords)
        for i in range(n):
            j = (i + 1) % n
            area += self.original_drawing_coords[i][0] * self.original_drawing_coords[j][1]
            area -= self.original_drawing_coords[j][0] * self.original_drawing_coords[i][1]
        px_area = abs(area) / 2.0
        
        cm_per_px = self.reference_length_cm.get() / self.reference_length_pixels.get()
        cm2 = px_area * (cm_per_px ** 2)
        self.result_area.set(f"{cm2:.2f} см²")

    def reset_measurements(self):
        self.original_drawing_coords = []
        self.original_reference_points = []
        self.reference_length_pixels.set(0)
        self.result_area.set("")
        self.render()

    def load_history(self): pass

if __name__ == "__main__":
    root = tk.Tk()
    app = WoundAnalyzerApp(root)
    root.mainloop()
