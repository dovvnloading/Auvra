//! Backend-private production render submission.  All feature bits below map
//! to an executable pass or resource in this renderer.
use auvra_native::render_world::{
    ExtractedEntity, PostEffect, RenderCapabilities, RenderExtraction, RenderFeatureBits,
};
use std::collections::{BTreeMap, HashMap};
use std::time::Instant;

pub struct ProductionFrame {
    pub pixel_hash: u64,
    pub cpu_submit_ms: f64,
    pub gpu_ms: Option<f64>,
    pub memory_bytes: u64,
    pub pipeline_cache_hit: bool,
    pub geometry_count: usize,
    pub batch_count: usize,
    pub pass_count: usize,
    pub fallback_count: usize,
    pub executed_passes: Vec<String>,
}

/// A two-point GPU timestamp query used to measure the complete production
/// render submission.  Query results are copied to a mappable staging buffer
/// only when a caller asks for the measurement, so unsupported adapters retain
/// the explicit `None` metric rather than a fabricated value.
pub struct GpuTiming {
    query_set: wgpu::QuerySet,
    resolve_buffer: wgpu::Buffer,
    readback_buffer: wgpu::Buffer,
    timestamp_period_ns: f32,
}

impl GpuTiming {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Option<Self> {
        let timestamp_period_ns = queue.get_timestamp_period();
        if !timestamp_period_ns.is_finite() || timestamp_period_ns <= 0.0 {
            return None;
        }
        let query_set = device.create_query_set(&wgpu::QuerySetDescriptor {
            label: Some("auvra-production-gpu-timestamps"),
            ty: wgpu::QueryType::Timestamp,
            count: 2,
        });
        let resolve_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("auvra-production-gpu-timestamp-resolve"),
            size: 256,
            usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let readback_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("auvra-production-gpu-timestamp-readback"),
            size: 256,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        Some(Self {
            query_set,
            resolve_buffer,
            readback_buffer,
            timestamp_period_ns,
        })
    }

    fn encode_resolve(&self, encoder: &mut wgpu::CommandEncoder) {
        encoder.resolve_query_set(&self.query_set, 0..2, &self.resolve_buffer, 0);
        encoder.copy_buffer_to_buffer(&self.resolve_buffer, 0, &self.readback_buffer, 0, 16);
    }

    pub fn read_ms(&self, device: &wgpu::Device) -> Result<Option<f64>, String> {
        let slice = self.readback_buffer.slice(0..16);
        let (sender, receiver) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |result| {
            let _ = sender.send(result);
        });
        device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|error| format!("GPU timestamp poll failed: {error:?}"))?;
        receiver
            .recv()
            .map_err(|error| error.to_string())?
            .map_err(|error| error.to_string())?;
        let mapped = slice
            .get_mapped_range()
            .map_err(|error| error.to_string())?;
        let mut start_bytes = [0_u8; 8];
        let mut end_bytes = [0_u8; 8];
        start_bytes.copy_from_slice(&mapped[..8]);
        end_bytes.copy_from_slice(&mapped[8..16]);
        let start = u64::from_le_bytes(start_bytes);
        let end = u64::from_le_bytes(end_bytes);
        drop(mapped);
        self.readback_buffer.unmap();
        if end < start {
            return Ok(None);
        }
        let elapsed_ms = (end - start) as f64 * f64::from(self.timestamp_period_ns) / 1_000_000.0;
        Ok(elapsed_ms.is_finite().then_some(elapsed_ms.max(0.0)))
    }

    fn memory_bytes(&self) -> u64 {
        512
    }
}

pub struct ProductionSubmission {
    pub cpu_submit_ms: f64,
    pub gpu_ms: Option<f64>,
    pub memory_bytes: u64,
    pub pipeline_cache_hit: bool,
}

struct ReusableBuffer {
    buffer: Option<wgpu::Buffer>,
    capacity: u64,
}

impl ReusableBuffer {
    fn new() -> Self {
        Self {
            buffer: None,
            capacity: 0,
        }
    }

    fn write(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        label: &'static str,
        usage: wgpu::BufferUsages,
        bytes: &[u8],
    ) {
        let required = u64::try_from(bytes.len().max(4)).unwrap_or(u64::MAX);
        if self.capacity < required {
            let capacity = required.next_power_of_two();
            self.buffer = Some(device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size: capacity,
                usage,
                mapped_at_creation: false,
            }));
            self.capacity = capacity;
        }
        if let Some(buffer) = self.buffer.as_ref() {
            queue.write_buffer(buffer, 0, bytes);
        }
    }

    fn buffer(&self) -> &wgpu::Buffer {
        self.buffer
            .as_ref()
            .expect("reusable GPU buffer was not prepared")
    }
}

struct GeometryBuffers {
    scene: ReusableBuffer,
    gizmo: ReusableBuffer,
    pick: ReusableBuffer,
    uniforms: ReusableBuffer,
    post_uniforms: ReusableBuffer,
}

impl GeometryBuffers {
    fn new() -> Self {
        Self {
            scene: ReusableBuffer::new(),
            gizmo: ReusableBuffer::new(),
            pick: ReusableBuffer::new(),
            uniforms: ReusableBuffer::new(),
            post_uniforms: ReusableBuffer::new(),
        }
    }

    fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        scene: &[u8],
        gizmo: &[u8],
        pick: &[u8],
        uniforms: &[u8],
        post_uniforms: &[u8],
    ) {
        self.scene.write(
            device,
            queue,
            "auvra-production-geometry",
            wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            scene,
        );
        self.gizmo.write(
            device,
            queue,
            "auvra-production-gizmo-geometry",
            wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            gizmo,
        );
        self.pick.write(
            device,
            queue,
            "auvra-production-pick-geometry",
            wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            pick,
        );
        self.uniforms.write(
            device,
            queue,
            "auvra-production-light-uniforms",
            wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            uniforms,
        );
        self.post_uniforms.write(
            device,
            queue,
            "auvra-production-post-uniforms",
            wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            post_uniforms,
        );
    }

    fn allocated_bytes(&self) -> u64 {
        self.scene
            .capacity
            .saturating_add(self.gizmo.capacity)
            .saturating_add(self.pick.capacity)
            .saturating_add(self.uniforms.capacity)
            .saturating_add(self.post_uniforms.capacity)
    }
}

pub fn capabilities() -> RenderCapabilities {
    RenderCapabilities::from_bits(RenderFeatureBits::all())
}

pub fn validate_adapter(adapter: &wgpu::Adapter) -> Result<(), String> {
    let requirements = [
        (
            wgpu::TextureFormat::Rgba16Float,
            wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            true,
            "HDR/PBR/post-processing",
        ),
        (
            wgpu::TextureFormat::Depth32Float,
            wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            false,
            "depth/shadow-map",
        ),
        (
            wgpu::TextureFormat::R32Uint,
            wgpu::TextureUsages::RENDER_ATTACHMENT,
            false,
            "integer entity-picking",
        ),
    ];
    for (format, usages, filterable, feature) in requirements {
        let available = adapter.get_texture_format_features(format);
        if !available.allowed_usages.contains(usages)
            || filterable
                && !available
                    .flags
                    .contains(wgpu::TextureFormatFeatureFlags::FILTERABLE)
        {
            return Err(format!(
                "portable production renderer requirement is unavailable: {feature} ({format:?})"
            ));
        }
    }
    Ok(())
}

/// Production pipelines are cached by scene sample count.  The single-sample
/// variant is created during device initialization; additional variants are
/// created once on first use and then reused for later frames.
pub struct ProductionPipelines {
    samples: BTreeMap<u32, SamplePipelines>,
    pbr_layout: wgpu::BindGroupLayout,
    post: wgpu::RenderPipeline,
    post_layout: wgpu::BindGroupLayout,
    surface_format: wgpu::TextureFormat,
    geometry: GeometryBuffers,
}

#[derive(Clone)]
struct SamplePipelines {
    pbr: wgpu::RenderPipeline,
    depth: wgpu::RenderPipeline,
    shadow_depth: wgpu::RenderPipeline,
    pick: wgpu::RenderPipeline,
}

impl SamplePipelines {
    fn new(device: &wgpu::Device, sample_count: u32) -> Self {
        Self {
            pbr: pbr_pipeline(device, wgpu::TextureFormat::Rgba16Float, sample_count).0,
            depth: depth_pipeline(device, sample_count),
            shadow_depth: depth_pipeline(device, 1),
            pick: pick_pipeline(device, 1),
        }
    }
}

impl ProductionPipelines {
    pub fn new(device: &wgpu::Device, output_format: wgpu::TextureFormat) -> Self {
        let (pbr, pbr_layout) = pbr_pipeline(device, wgpu::TextureFormat::Rgba16Float, 1);
        let (post, post_layout) = post_pipeline(device, output_format);
        let mut samples = BTreeMap::new();
        samples.insert(
            1,
            SamplePipelines {
                pbr,
                depth: depth_pipeline(device, 1),
                shadow_depth: depth_pipeline(device, 1),
                pick: pick_pipeline(device, 1),
            },
        );
        Self {
            samples,
            pbr_layout,
            post,
            post_layout,
            surface_format: output_format,
            geometry: GeometryBuffers::new(),
        }
    }

    fn sample_pipelines(
        &mut self,
        device: &wgpu::Device,
        sample_count: u32,
    ) -> (SamplePipelines, bool) {
        if let Some(pipelines) = self.samples.get(&sample_count) {
            return (pipelines.clone(), true);
        }
        let pipelines = SamplePipelines::new(device, sample_count);
        self.samples.insert(sample_count, pipelines.clone());
        (pipelines, false)
    }

    pub fn ensure_surface_format(&mut self, device: &wgpu::Device, format: wgpu::TextureFormat) {
        if self.surface_format != format {
            let (post, post_layout) = post_pipeline(device, format);
            self.post = post;
            self.post_layout = post_layout;
            self.surface_format = format;
        }
    }
}

/// Interleaved vertex consumed by the shadow, depth, PBR, and gizmo passes.
/// This struct is the single definition of that layout: the CPU packers emit
/// it, every pipeline derives its stride and attribute offsets from it, and
/// every draw counts whole vertices of it.  The WGSL vertex inputs mirror
/// `ATTRIBUTES` (see the shader input tests below).
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
struct SceneVertex {
    position: [f32; 3],
    color: [f32; 4],
    /// Metallic and roughness factors.
    material: [f32; 2],
}

impl SceneVertex {
    const STRIDE: wgpu::BufferAddress = size_of::<Self>() as wgpu::BufferAddress;
    const ATTRIBUTES: [wgpu::VertexAttribute; 3] = [
        wgpu::VertexAttribute {
            format: wgpu::VertexFormat::Float32x3,
            offset: std::mem::offset_of!(SceneVertex, position) as wgpu::BufferAddress,
            shader_location: 0,
        },
        wgpu::VertexAttribute {
            format: wgpu::VertexFormat::Float32x4,
            offset: std::mem::offset_of!(SceneVertex, color) as wgpu::BufferAddress,
            shader_location: 1,
        },
        wgpu::VertexAttribute {
            format: wgpu::VertexFormat::Float32x2,
            offset: std::mem::offset_of!(SceneVertex, material) as wgpu::BufferAddress,
            shader_location: 2,
        },
    ];
    /// Depth-only passes read the position alone but step through the same
    /// interleaved buffer, so they share the stride.
    const POSITION_ATTRIBUTES: [wgpu::VertexAttribute; 1] = [Self::ATTRIBUTES[0]];
    const BUFFERS: [Option<wgpu::VertexBufferLayout<'static>>; 1] =
        [Some(wgpu::VertexBufferLayout {
            array_stride: Self::STRIDE,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &Self::ATTRIBUTES,
        })];
    const POSITION_BUFFERS: [Option<wgpu::VertexBufferLayout<'static>>; 1] =
        [Some(wgpu::VertexBufferLayout {
            array_stride: Self::STRIDE,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &Self::POSITION_ATTRIBUTES,
        })];

    fn new(position: (f32, f32, f32), color: [f32; 4], metallic: f32, roughness: f32) -> Self {
        Self {
            position: [position.0, position.1, position.2],
            color,
            material: [metallic, roughness],
        }
    }
}

/// Serialize vertices in `SceneVertex` field order, which `#[repr(C)]` makes
/// identical to the attribute offsets declared above.
fn vertex_bytes(vertices: &[SceneVertex]) -> Vec<u8> {
    let mut out = Vec::with_capacity(vertices.len() * SceneVertex::STRIDE as usize);
    for vertex in vertices {
        for value in vertex
            .position
            .iter()
            .chain(&vertex.color)
            .chain(&vertex.material)
        {
            out.extend_from_slice(&value.to_ne_bytes());
        }
    }
    out
}

/// Draw range covering every packed vertex.  Packers emit whole triangles
/// only, so an empty scene draws nothing instead of a partial primitive.
fn vertex_range(vertices: &[SceneVertex]) -> std::ops::Range<u32> {
    0..u32::try_from(vertices.len()).unwrap_or(u32::MAX)
}

pub fn render_offscreen(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    format: wgpu::TextureFormat,
    pipelines: &mut ProductionPipelines,
    timing: Option<&GpuTiming>,
    extraction: &RenderExtraction,
    width: u32,
    height: u32,
) -> Result<ProductionFrame, String> {
    // The post-processing pipeline is shared with the visible viewport, whose
    // swapchain may use a different color format.  Rebind it to the target
    // before encoding this offscreen frame so a prior viewport presentation
    // cannot leave a format-incompatible pipeline cached.
    pipelines.ensure_surface_format(device, format);
    let target = texture(
        device,
        "auvra-production-srgb",
        width,
        height,
        format,
        wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
    );
    let target_view = target.create_view(&Default::default());
    let mut submission = render_production_to_view(
        device,
        queue,
        pipelines,
        timing,
        extraction,
        width,
        height,
        &target_view,
    )?;
    let bytes_per_row = wgpu::util::align_to(width * 4, wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
    let readback = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("auvra-production-readback"),
        size: u64::from(bytes_per_row) * u64::from(height),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut copy = device.create_command_encoder(&Default::default());
    copy.copy_texture_to_buffer(
        wgpu::TexelCopyTextureInfo {
            texture: &target,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        wgpu::TexelCopyBufferInfo {
            buffer: &readback,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(bytes_per_row),
                rows_per_image: Some(height),
            },
        },
        wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
    );
    queue.submit(Some(copy.finish()));
    let slice = readback.slice(..);
    let (sender, receiver) = std::sync::mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |result| {
        let _ = sender.send(result);
    });
    device
        .poll(wgpu::PollType::wait_indefinitely())
        .map_err(|error| format!("readback poll failed: {error:?}"))?;
    receiver
        .recv()
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())?;
    let mapped = slice
        .get_mapped_range()
        .map_err(|error| error.to_string())?;
    let mut pixels = Vec::with_capacity((width * height * 4) as usize);
    for row in mapped
        .chunks_exact(bytes_per_row as usize)
        .take(height as usize)
    {
        pixels.extend_from_slice(&row[..(width * 4) as usize]);
    }
    let hash = fnv1a(&pixels);
    drop(mapped);
    readback.unmap();
    submission.memory_bytes = submission
        .memory_bytes
        .saturating_add(texture_memory_bytes(width, height, format, 1))
        .saturating_add(u64::from(bytes_per_row) * u64::from(height));
    submission.gpu_ms = timing
        .map(|timer| timer.read_ms(device))
        .transpose()?
        .flatten();
    let executed = extraction
        .plan
        .passes
        .iter()
        .filter(|pass| pass.enabled)
        .map(|pass| pass_name(pass.kind))
        .collect::<Vec<_>>();
    let fallbacks = extraction
        .plan
        .passes
        .iter()
        .filter(|pass| pass.fallback.is_some())
        .count();
    Ok(ProductionFrame {
        pixel_hash: hash,
        cpu_submit_ms: submission.cpu_submit_ms,
        gpu_ms: submission.gpu_ms,
        memory_bytes: submission.memory_bytes,
        pipeline_cache_hit: submission.pipeline_cache_hit,
        geometry_count: extraction.snapshot.entities.len(),
        batch_count: extraction.snapshot.batches.len(),
        pass_count: executed.len(),
        fallback_count: fallbacks,
        executed_passes: executed,
    })
}

/// Render the same production passes used by reference frames directly into
/// the configured viewport surface.  The surface is only the final color
/// target; depth, shadows, picking, gizmos, HDR lighting, and post-processing
/// remain part of this frame just as they are for offscreen renders.
pub fn present_production(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    view: &wgpu::TextureView,
    format: wgpu::TextureFormat,
    pipelines: &mut ProductionPipelines,
    timing: Option<&GpuTiming>,
    extraction: &RenderExtraction,
    width: u32,
    height: u32,
) -> Result<ProductionSubmission, String> {
    // Keep the shared post-processing pipeline aligned with the actual
    // swapchain view.  Offscreen reference renders may have switched the
    // cached output format since the viewport was last pumped.
    pipelines.ensure_surface_format(device, format);
    let mut submission = render_production_to_view(
        device, queue, pipelines, timing, extraction, width, height, view,
    )?;
    submission.gpu_ms = timing
        .map(|timer| timer.read_ms(device))
        .transpose()?
        .flatten();
    Ok(submission)
}

fn render_production_to_view(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    pipelines: &mut ProductionPipelines,
    timing: Option<&GpuTiming>,
    extraction: &RenderExtraction,
    width: u32,
    height: u32,
    target_view: &wgpu::TextureView,
) -> Result<ProductionSubmission, String> {
    let sample_count = u32::from(extraction.snapshot.msaa_samples).max(1);
    let (sample_pipelines, pipeline_cache_hit) = pipelines.sample_pipelines(device, sample_count);
    let entity_indices = entity_indices(extraction);
    let vertices = scene_vertices(extraction, &entity_indices);
    let bytes = vertex_bytes(&vertices);
    let gizmo = gizmo_vertices(extraction, &entity_indices);
    let gizmo_bytes = vertex_bytes(&gizmo);
    let pick_bytes = pick_vertices(extraction);
    let uniforms_bytes = uniform_bytes(extraction);
    let post_uniform_bytes = post_uniform_bytes(extraction);
    pipelines.geometry.prepare(
        device,
        queue,
        &bytes,
        &gizmo_bytes,
        &pick_bytes,
        &uniforms_bytes,
        &post_uniform_bytes,
    );
    let buffer = pipelines.geometry.scene.buffer();
    let gizmo_buffer = pipelines.geometry.gizmo.buffer();
    let pick_buffer = pipelines.geometry.pick.buffer();
    let uniforms = pipelines.geometry.uniforms.buffer();
    let post_uniforms = pipelines.geometry.post_uniforms.buffer();
    let mut memory_bytes = pipelines.geometry.allocated_bytes();
    let hdr_usage = wgpu::TextureUsages::RENDER_ATTACHMENT
        | if sample_count == 1 {
            wgpu::TextureUsages::TEXTURE_BINDING
        } else {
            wgpu::TextureUsages::empty()
        };
    let hdr = texture_with_samples(
        device,
        "auvra-production-hdr",
        width,
        height,
        wgpu::TextureFormat::Rgba16Float,
        hdr_usage,
        sample_count,
    );
    let hdr_view = hdr.create_view(&Default::default());
    let hdr_resolve = (sample_count > 1).then(|| {
        texture(
            device,
            "auvra-production-hdr-resolve",
            width,
            height,
            wgpu::TextureFormat::Rgba16Float,
            wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        )
    });
    let hdr_resolve_view = hdr_resolve
        .as_ref()
        .map(|texture| texture.create_view(&Default::default()));
    let hdr_output_view = hdr_resolve_view.as_ref().unwrap_or(&hdr_view);
    memory_bytes = memory_bytes
        .saturating_add(texture_memory_bytes(
            width,
            height,
            wgpu::TextureFormat::Rgba16Float,
            sample_count,
        ))
        .saturating_add(
            hdr_resolve_view
                .as_ref()
                .map(|_| texture_memory_bytes(width, height, wgpu::TextureFormat::Rgba16Float, 1))
                .unwrap_or(0),
        )
        .saturating_add(texture_memory_bytes(
            width,
            height,
            wgpu::TextureFormat::Depth32Float,
            sample_count,
        ))
        .saturating_add(texture_memory_bytes(
            1024,
            1024,
            wgpu::TextureFormat::Depth32Float,
            1,
        ))
        .saturating_add(texture_memory_bytes(
            width,
            height,
            wgpu::TextureFormat::R32Uint,
            1,
        ))
        .saturating_add(texture_memory_bytes(
            width,
            height,
            wgpu::TextureFormat::Depth32Float,
            1,
        ));
    if let Some(timer) = timing {
        memory_bytes = memory_bytes.saturating_add(timer.memory_bytes());
    }
    let depth_texture = texture_with_samples(
        device,
        "auvra-production-depth",
        width,
        height,
        wgpu::TextureFormat::Depth32Float,
        wgpu::TextureUsages::RENDER_ATTACHMENT,
        sample_count,
    );
    let depth_view = depth_texture.create_view(&Default::default());
    let shadow = texture(
        device,
        "auvra-production-shadow-map",
        1024,
        1024,
        wgpu::TextureFormat::Depth32Float,
        wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
    );
    let shadow_view = shadow.create_view(&Default::default());
    let pick_texture = texture(
        device,
        "auvra-production-pick-target",
        width,
        height,
        wgpu::TextureFormat::R32Uint,
        wgpu::TextureUsages::RENDER_ATTACHMENT,
    );
    let pick_view = pick_texture.create_view(&Default::default());
    let pick_depth_texture = texture(
        device,
        "auvra-production-pick-depth",
        width,
        height,
        wgpu::TextureFormat::Depth32Float,
        wgpu::TextureUsages::RENDER_ATTACHMENT,
    );
    let pick_depth_view = pick_depth_texture.create_view(&Default::default());
    let shadow_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
        label: Some("auvra-production-shadow-sampler"),
        address_mode_u: wgpu::AddressMode::ClampToEdge,
        address_mode_v: wgpu::AddressMode::ClampToEdge,
        address_mode_w: wgpu::AddressMode::ClampToEdge,
        compare: Some(wgpu::CompareFunction::LessEqual),
        ..Default::default()
    });
    let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("auvra-production-lights-and-shadow"),
        layout: &pipelines.pbr_layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: uniforms.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::TextureView(&shadow_view),
            },
            wgpu::BindGroupEntry {
                binding: 2,
                resource: wgpu::BindingResource::Sampler(&shadow_sampler),
            },
        ],
    });
    let sampler = device.create_sampler(&Default::default());
    let post_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("auvra-production-post"),
        layout: &pipelines.post_layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(hdr_output_view),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::Sampler(&sampler),
            },
            wgpu::BindGroupEntry {
                binding: 2,
                resource: post_uniforms.as_entire_binding(),
            },
        ],
    });
    let submit_started = Instant::now();
    let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("auvra-production-frame"),
    });
    {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("shadow-maps"),
            color_attachments: &[],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: &shadow_view,
                depth_ops: Some(wgpu::Operations {
                    load: wgpu::LoadOp::Clear(1.0),
                    store: wgpu::StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            occlusion_query_set: None,
            timestamp_writes: timing.map(|timer| wgpu::RenderPassTimestampWrites {
                query_set: &timer.query_set,
                beginning_of_pass_write_index: Some(0),
                end_of_pass_write_index: None,
            }),
            multiview_mask: None,
        });
        pass.set_pipeline(&sample_pipelines.shadow_depth);
        pass.set_vertex_buffer(0, buffer.slice(..));
        pass.draw(vertex_range(&vertices), 0..1);
    }
    {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("depth-prepass"),
            color_attachments: &[],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: &depth_view,
                depth_ops: Some(wgpu::Operations {
                    load: wgpu::LoadOp::Clear(1.0),
                    store: wgpu::StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            occlusion_query_set: None,
            timestamp_writes: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&sample_pipelines.depth);
        pass.set_vertex_buffer(0, buffer.slice(..));
        pass.draw(vertex_range(&vertices), 0..1);
    }
    {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("hdr-pbr-lighting"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &hdr_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: &depth_view,
                depth_ops: Some(wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            occlusion_query_set: None,
            timestamp_writes: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&sample_pipelines.pbr);
        pass.set_bind_group(0, &bind, &[]);
        pass.set_vertex_buffer(0, buffer.slice(..));
        pass.draw(vertex_range(&vertices), 0..1);
    }
    {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("integer-entity-picking"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &pick_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: &pick_depth_view,
                depth_ops: Some(wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            occlusion_query_set: None,
            timestamp_writes: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&sample_pipelines.pick);
        pass.set_vertex_buffer(0, pick_buffer.slice(..));
        pass.draw(0..(pick_bytes.len() as u32 / 16), 0..1);
    }
    {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("editor-gizmo-overlay"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &hdr_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: &depth_view,
                depth_ops: Some(wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            occlusion_query_set: None,
            timestamp_writes: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&sample_pipelines.pbr);
        pass.set_bind_group(0, &bind, &[]);
        pass.set_vertex_buffer(0, gizmo_buffer.slice(..));
        pass.draw(vertex_range(&gizmo), 0..1);
    }
    if let Some(resolve_view) = hdr_resolve_view.as_ref() {
        let _resolve_pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("msaa-resolve"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &hdr_view,
                depth_slice: None,
                resolve_target: Some(resolve_view),
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            occlusion_query_set: None,
            timestamp_writes: None,
            multiview_mask: None,
        });
    }
    {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("aces-post-chain"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            occlusion_query_set: None,
            timestamp_writes: timing.map(|timer| wgpu::RenderPassTimestampWrites {
                query_set: &timer.query_set,
                beginning_of_pass_write_index: None,
                end_of_pass_write_index: Some(1),
            }),
            multiview_mask: None,
        });
        pass.set_pipeline(&pipelines.post);
        pass.set_bind_group(0, &post_bind, &[]);
        pass.draw(0..3, 0..1);
    }
    if let Some(timer) = timing {
        timer.encode_resolve(&mut encoder);
    }
    queue.submit(Some(encoder.finish()));
    let cpu_submit_ms = submit_started.elapsed().as_secs_f64() * 1000.0;
    Ok(ProductionSubmission {
        cpu_submit_ms,
        gpu_ms: None,
        memory_bytes,
        pipeline_cache_hit,
    })
}

fn texture_memory_bytes(
    width: u32,
    height: u32,
    format: wgpu::TextureFormat,
    sample_count: u32,
) -> u64 {
    u64::from(width)
        .saturating_mul(u64::from(height))
        .saturating_mul(u64::from(format.block_copy_size(None).unwrap_or(4)))
        .saturating_mul(u64::from(sample_count))
}

fn texture(
    device: &wgpu::Device,
    label: &str,
    width: u32,
    height: u32,
    format: wgpu::TextureFormat,
    usage: wgpu::TextureUsages,
) -> wgpu::Texture {
    texture_with_samples(device, label, width, height, format, usage, 1)
}

fn texture_with_samples(
    device: &wgpu::Device,
    label: &str,
    width: u32,
    height: u32,
    format: wgpu::TextureFormat,
    usage: wgpu::TextureUsages,
    sample_count: u32,
) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage,
        view_formats: &[],
        // Plain 2D textures: let wgpu infer the binding view, as it did before this field existed.
        texture_binding_view_dimension: None,
    })
}
fn entity_indices(extraction: &RenderExtraction) -> HashMap<u64, usize> {
    extraction
        .snapshot
        .entities
        .iter()
        .enumerate()
        .map(|(index, entity)| (entity.id, index))
        .collect()
}

fn scene_vertices(
    extraction: &RenderExtraction,
    indices: &HashMap<u64, usize>,
) -> Vec<SceneVertex> {
    let mut out = Vec::with_capacity(extraction.snapshot.entities.len() * 3);
    // Batch order is part of immutable extraction. Material/mesh/LOD peers are
    // submitted contiguously in one bounded GPU buffer publication.
    for batch in extraction.snapshot.batches.iter() {
        for entity_id in batch.entity_ids.iter() {
            let Some(entity) = indices
                .get(entity_id)
                .and_then(|index| extraction.snapshot.entities.get(*index))
            else {
                continue;
            };
            for position in projected_triangle(entity) {
                out.push(SceneVertex::new(
                    position,
                    entity.material.base_color_factor,
                    entity.material.metallic,
                    entity.material.roughness,
                ));
            }
        }
    }
    out
}
fn gizmo_vertices(
    extraction: &RenderExtraction,
    indices: &HashMap<u64, usize>,
) -> Vec<SceneVertex> {
    let mut out = Vec::with_capacity(extraction.snapshot.gizmos.len() * 3);
    for gizmo in extraction.snapshot.gizmos.iter() {
        if let Some(entity) = indices
            .get(&gizmo.entity_id)
            .and_then(|index| extraction.snapshot.entities.get(*index))
        {
            // Gizmo identity is resolved by the integer pick pass; this
            // overlay only carries the highlight color and material.
            for position in projected_triangle(entity) {
                out.push(SceneVertex::new(position, [1.0, 0.72, 0.1, 1.0], 0.0, 0.45));
            }
        }
    }
    out
}
fn pick_vertices(extraction: &RenderExtraction) -> Vec<u8> {
    let mut out = Vec::with_capacity(extraction.snapshot.entities.len() * 48);
    for entity in extraction.snapshot.entities.iter() {
        for (px, py, pz) in projected_triangle(entity) {
            out.extend_from_slice(&px.to_ne_bytes());
            out.extend_from_slice(&py.to_ne_bytes());
            out.extend_from_slice(&pz.to_ne_bytes());
            out.extend_from_slice(&entity.pick_id.to_ne_bytes());
        }
    }
    if out.is_empty() {
        for _ in 0..3 {
            out.extend_from_slice(&0.0_f32.to_ne_bytes());
            out.extend_from_slice(&0.0_f32.to_ne_bytes());
            out.extend_from_slice(&0.0_f32.to_ne_bytes());
            out.extend_from_slice(&0_u32.to_ne_bytes());
        }
    }
    out
}

fn projected_triangle(entity: &ExtractedEntity) -> [(f32, f32, f32); 3] {
    let animation_offset = entity
        .animation
        .map(|sample| sample.normalized_time_micros as f32 / 100_000_000.0)
        .unwrap_or(0.0);
    let x = entity.position[0] + animation_offset;
    let y = entity.position[1];
    let z = entity.position[2].clamp(-1.0, 1.0);
    let lod_scale = 1.0 / (1.0 + entity.lod as f32 * 0.25);
    let radius = (entity.radius * 0.02 * lod_scale).clamp(0.004, 0.2);
    let scale_x = entity.scale[0].clamp(0.0001, 1_000_000.0);
    let scale_y = entity.scale[1].clamp(0.0001, 1_000_000.0);
    let qx = entity.rotation[0];
    let qy = entity.rotation[1];
    let qz = entity.rotation[2];
    let qw = entity.rotation[3];
    let sin_z = 2.0 * (qw * qz + qx * qy);
    let cos_z = 1.0 - 2.0 * (qy * qy + qz * qz);
    let transform = |local_x: f32, local_y: f32| {
        (
            (x + cos_z * local_x * scale_x - sin_z * local_y * scale_y).clamp(-1.0, 1.0),
            (y + sin_z * local_x * scale_x + cos_z * local_y * scale_y).clamp(-1.0, 1.0),
            z,
        )
    };
    [
        transform(-radius, -radius),
        transform(0.0, radius),
        transform(radius, -radius),
    ]
}
fn uniform_bytes(extraction: &RenderExtraction) -> Vec<u8> {
    let mut directional = 0_u32;
    let mut point = 0_u32;
    let mut spot = 0_u32;
    for light in extraction.snapshot.lights.iter() {
        match light.light.kind {
            auvra_native::render_world::LightKind::Directional => directional += 1,
            auvra_native::render_world::LightKind::Point => point += 1,
            auvra_native::render_world::LightKind::Spot => spot += 1,
        }
    }
    [
        directional.to_ne_bytes(),
        point.to_ne_bytes(),
        spot.to_ne_bytes(),
        u32::from(extraction.snapshot.ibl.is_some()).to_ne_bytes(),
        0.18_f32.to_ne_bytes(),
        0.2_f32.to_ne_bytes(),
        0.25_f32.to_ne_bytes(),
        1.0_f32.to_ne_bytes(),
    ]
    .concat()
}

fn post_uniform_bytes(extraction: &RenderExtraction) -> Vec<u8> {
    let mask = post_effect_mask(&extraction.snapshot.post_effects);
    let use_fxaa =
        post_chain_uses_fxaa(extraction.snapshot.fxaa, &extraction.snapshot.post_effects);
    [
        mask.to_ne_bytes(),
        u32::from(use_fxaa).to_ne_bytes(),
        (extraction.snapshot.post_effects.len() as u32).to_ne_bytes(),
    ]
    .concat()
}

fn post_effect_mask(effects: &[PostEffect]) -> u32 {
    effects.iter().fold(0_u32, |mask, effect| {
        mask | match effect {
            PostEffect::Bloom => 1 << 0,
            PostEffect::ColorGrading => 1 << 1,
            PostEffect::Vignette => 1 << 2,
            PostEffect::Sharpen => 1 << 3,
            PostEffect::Fxaa => 1 << 4,
        }
    })
}

fn post_chain_uses_fxaa(fxaa: bool, effects: &[PostEffect]) -> bool {
    fxaa || post_effect_mask(effects) & (1 << 4) != 0
}
const PBR_SHADER: &str = r#"
struct Parameters {
    counts: vec4<u32>,
    ambient: vec4<f32>,
}
@group(0) @binding(0) var<uniform> parameters: Parameters;
@group(0) @binding(1) var shadow_map: texture_depth_2d;
@group(0) @binding(2) var shadow_sampler: sampler_comparison;

struct VertexInput {
    @location(0) position: vec3<f32>,
    @location(1) color: vec4<f32>,
    @location(2) material: vec2<f32>,
}
struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec4<f32>,
    @location(1) material: vec2<f32>,
    @location(2) shadow_uv: vec2<f32>,
}
@vertex fn vs(input: VertexInput) -> VertexOutput {
    var output: VertexOutput;
    output.position = vec4(input.position, 1.0);
    output.color = input.color;
    output.material = input.material;
    output.shadow_uv = input.position.xy * vec2(0.5, -0.5) + vec2(0.5);
    return output;
}
@fragment fn fs(input: VertexOutput) -> @location(0) vec4<f32> {
    let metallic = input.material.x;
    let roughness = max(input.material.y, 0.04);
    let ibl = 0.08 * f32(parameters.counts.w);
    let directional = 0.32 * f32(parameters.counts.x);
    let point = 0.12 * f32(parameters.counts.y);
    let spot = 0.18 * f32(parameters.counts.z);
    let shadow_uv = clamp(input.shadow_uv + vec2(0.012, -0.012), vec2(0.001), vec2(0.999));
    let shadow_visibility = textureSampleCompare(shadow_map, shadow_sampler, shadow_uv, 0.51);
    let ambient = parameters.ambient.rgb + vec3(ibl);
    let direct = (vec3(0.45, 0.48, 0.52) + vec3(directional + point + spot))
        * (0.45 + 0.55 * shadow_visibility);
    let specular = mix(vec3(0.04), input.color.rgb, metallic) * (1.0 - roughness);
    return vec4(input.color.rgb * (ambient + direct) * (1.0 - metallic) + specular, 1.0);
}
"#;
const DEPTH_SHADER: &str =
    r#"@vertex fn vs(@location(0)p:vec3<f32>)->@builtin(position)vec4<f32>{return vec4(p,1.);}"#;

fn pbr_pipeline(
    device: &wgpu::Device,
    format: wgpu::TextureFormat,
    sample_count: u32,
) -> (wgpu::RenderPipeline, wgpu::BindGroupLayout) {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("auvra-pbr"),
        source: wgpu::ShaderSource::Wgsl(PBR_SHADER.into()),
    });
    let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("auvra-pbr-layout"),
        entries: &[
            wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 1,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Depth,
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 2,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Comparison),
                count: None,
            },
        ],
    });
    let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("auvra-pbr-pl"),
        bind_group_layouts: &[Some(&layout)],
        immediate_size: 0,
    });
    let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("auvra-pbr-pipeline"),
        layout: Some(&pl),
        vertex: vertex_state(&shader, "vs"),
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("fs"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(wgpu::BlendState::REPLACE),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        primitive: Default::default(),
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth32Float,
            depth_write_enabled: Some(false),
            depth_compare: Some(wgpu::CompareFunction::LessEqual),
            stencil: Default::default(),
            bias: Default::default(),
        }),
        multisample: wgpu::MultisampleState {
            count: sample_count,
            mask: !0,
            alpha_to_coverage_enabled: false,
        },
        multiview_mask: None,
        cache: None,
    });
    (pipeline, layout)
}
fn vertex_state<'a>(shader: &'a wgpu::ShaderModule, entry: &'a str) -> wgpu::VertexState<'a> {
    wgpu::VertexState {
        module: shader,
        entry_point: Some(entry),
        buffers: &SceneVertex::BUFFERS,
        compilation_options: Default::default(),
    }
}
fn depth_pipeline(device: &wgpu::Device, sample_count: u32) -> wgpu::RenderPipeline {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("auvra-depth"),
        source: wgpu::ShaderSource::Wgsl(DEPTH_SHADER.into()),
    });
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("auvra-depth-pipeline"),
        layout: None,
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("vs"),
            buffers: &SceneVertex::POSITION_BUFFERS,
            compilation_options: Default::default(),
        },
        fragment: None,
        primitive: Default::default(),
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth32Float,
            depth_write_enabled: Some(true),
            depth_compare: Some(wgpu::CompareFunction::LessEqual),
            stencil: Default::default(),
            bias: Default::default(),
        }),
        multisample: wgpu::MultisampleState {
            count: sample_count,
            mask: !0,
            alpha_to_coverage_enabled: false,
        },
        multiview_mask: None,
        cache: None,
    })
}
fn pick_pipeline(device: &wgpu::Device, sample_count: u32) -> wgpu::RenderPipeline {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("auvra-pick"), source: wgpu::ShaderSource::Wgsl(r#"struct O{@builtin(position)p:vec4<f32>,@interpolate(flat)@location(0)id:u32};@vertex fn vs(@location(0)p:vec3<f32>,@location(3)id:u32)->O{var o:O;o.p=vec4(p,1.);o.id=id;return o;}@fragment fn fs(o:O)->@location(0)u32{return o.id;}"#.into()) });
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("auvra-pick-pipeline"),
        layout: None,
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("vs"),
            buffers: &[Some(wgpu::VertexBufferLayout {
                array_stride: 16,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &[
                    wgpu::VertexAttribute {
                        format: wgpu::VertexFormat::Float32x3,
                        offset: 0,
                        shader_location: 0,
                    },
                    wgpu::VertexAttribute {
                        format: wgpu::VertexFormat::Uint32,
                        offset: 12,
                        shader_location: 3,
                    },
                ],
            })],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("fs"),
            targets: &[Some(wgpu::ColorTargetState {
                format: wgpu::TextureFormat::R32Uint,
                blend: None,
                write_mask: wgpu::ColorWrites::RED,
            })],
            compilation_options: Default::default(),
        }),
        primitive: Default::default(),
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth32Float,
            depth_write_enabled: Some(false),
            depth_compare: Some(wgpu::CompareFunction::LessEqual),
            stencil: Default::default(),
            bias: Default::default(),
        }),
        multisample: wgpu::MultisampleState {
            count: sample_count,
            mask: !0,
            alpha_to_coverage_enabled: false,
        },
        multiview_mask: None,
        cache: None,
    })
}
fn post_pipeline(
    device: &wgpu::Device,
    format: wgpu::TextureFormat,
) -> (wgpu::RenderPipeline, wgpu::BindGroupLayout) {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("auvra-aces-post"),
        source: wgpu::ShaderSource::Wgsl(
            r#"
struct PostParameters {
    effect_mask: u32,
    use_fxaa: u32,
    effect_count: u32,
}
@group(0) @binding(0) var hdr: texture_2d<f32>;
@group(0) @binding(1) var hdr_sampler: sampler;
@group(0) @binding(2) var<uniform> parameters: PostParameters;

@vertex fn vs(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
    var positions = array<vec2<f32>, 3>(vec2(-1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
    return vec4(positions[index], 0.0, 1.0);
}

fn sample_hdr(uv: vec2<f32>) -> vec3<f32> {
    return textureSampleLevel(hdr, hdr_sampler, clamp(uv, vec2(0.0), vec2(1.0)), 0.0).rgb;
}

@fragment fn fs(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let size = vec2<f32>(textureDimensions(hdr));
    let uv = position.xy / size;
    let pixel = vec2(1.0) / size;
    let north = sample_hdr(uv + vec2(0.0, pixel.y));
    let south = sample_hdr(uv - vec2(0.0, pixel.y));
    let east = sample_hdr(uv + vec2(pixel.x, 0.0));
    let west = sample_hdr(uv - vec2(pixel.x, 0.0));
    let center = sample_hdr(uv);
    var color = center;
    if parameters.use_fxaa != 0u {
        color = (center * 2.0 + north + south + east + west) / 6.0;
    }
    if (parameters.effect_mask & 1u) != 0u {
        color += max(color - vec3(0.65), vec3(0.0)) * 0.12;
    }
    if (parameters.effect_mask & 2u) != 0u {
        color *= vec3(1.035, 1.0, 0.965);
    }
    if (parameters.effect_mask & 4u) != 0u {
        let centered = uv * 2.0 - vec2(1.0);
        color *= 1.0 - 0.16 * dot(centered, centered);
    }
    if (parameters.effect_mask & 8u) != 0u {
        color += (center - (north + south + east + west) * 0.25) * 0.18;
    }
    let mapped = color / (color + vec3(1.0));
    let aces = mapped * (mapped * 2.51 + vec3(0.03))
        / (mapped * (mapped * 2.43 + vec3(0.59)) + vec3(0.14));
    return vec4(pow(max(aces, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
}
"#
            .into(),
        ),
    });
    let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("auvra-post-layout"),
        entries: &[
            wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Float { filterable: true },
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 1,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 2,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
        ],
    });
    let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("auvra-post-pl"),
        bind_group_layouts: &[Some(&layout)],
        immediate_size: 0,
    });
    let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("auvra-post-pipeline"),
        layout: Some(&pl),
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("vs"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("fs"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(wgpu::BlendState::REPLACE),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        primitive: Default::default(),
        depth_stencil: None,
        multisample: Default::default(),
        multiview_mask: None,
        cache: None,
    });
    (pipeline, layout)
}
fn pass_name(kind: auvra_native::render_world::RenderPassKind) -> String {
    serde_json::to_string(&kind)
        .unwrap_or_else(|_| "unknown".into())
        .trim_matches('"')
        .to_owned()
}
fn fnv1a(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf29ce484222325_u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn capabilities_have_all_sixteen_bits() {
        let caps = capabilities();
        assert_eq!(caps.features.len(), 16);
        assert_eq!(caps.bits.0, RenderFeatureBits::ALL);
        assert!(caps.features.iter().all(|feature| feature.supported));
    }

    #[test]
    fn msaa_does_not_implicitly_enable_fxaa() {
        assert!(!post_chain_uses_fxaa(false, &[PostEffect::Bloom]));
        assert!(post_chain_uses_fxaa(true, &[]));
        assert!(post_chain_uses_fxaa(false, &[PostEffect::Fxaa]));
    }

    fn test_extraction(count: u64) -> RenderExtraction {
        use auvra_native::render_world::{
            Frustum, LodLevel, MaterialReference, Plane, WorldRenderEntity, WorldRenderInput,
            extract_render_world,
        };
        let entities = (1..=count)
            .map(|id| WorldRenderEntity {
                id,
                mesh_id: 7,
                position: [id as f32 * 0.1 - 0.5, 0.0, 0.0],
                rotation: [0.0, 0.0, 0.0, 1.0],
                scale: [1.0, 1.0, 1.0],
                radius: 1.0,
                material: MaterialReference {
                    material_id: id,
                    base_color_factor: [id as f32 / count as f32, 0.2, 0.3, 1.0],
                    metallic: 0.25,
                    roughness: 0.75,
                    base_color_texture: None,
                    normal_texture: None,
                    metallic_roughness_texture: None,
                },
                lods: vec![LodLevel {
                    level: 0,
                    max_distance: f32::MAX,
                }],
                animation: None,
                selected: id == 1,
            })
            .collect();
        extract_render_world(
            &WorldRenderInput {
                world_revision: 1,
                fixed_tick: 0,
                camera_position: [0.0, 0.0, 2.0],
                frustum: Frustum {
                    planes: [Plane {
                        normal: [1.0, 0.0, 0.0],
                        distance: 1_000.0,
                    }; 6],
                },
                entities,
                lights: Vec::new(),
                ibl: None,
                post_effects: Vec::new(),
                msaa_samples: 0,
                fxaa: false,
            },
            capabilities(),
        )
        .unwrap()
    }

    #[test]
    fn scene_vertex_layout_is_one_consistent_definition() {
        let stride = SceneVertex::STRIDE;
        assert_eq!(stride as usize, size_of::<SceneVertex>());
        let vertex = SceneVertex::new((1.0, 2.0, 3.0), [0.1, 0.2, 0.3, 0.4], 0.5, 0.6);
        assert_eq!(vertex_bytes(&[vertex]).len() as u64, stride);
        // Attributes tile the stride exactly: in bounds, ordered, no gaps.
        let mut next_offset = 0;
        for attribute in SceneVertex::ATTRIBUTES {
            assert_eq!(attribute.offset, next_offset);
            next_offset += attribute.format.size();
            assert!(next_offset <= stride);
        }
        assert_eq!(next_offset, stride);
        for buffers in [&SceneVertex::BUFFERS, &SceneVertex::POSITION_BUFFERS] {
            let layout = buffers[0].as_ref().unwrap();
            assert_eq!(layout.array_stride, stride);
            assert!(
                layout
                    .attributes
                    .iter()
                    .all(|attribute| attribute.offset + attribute.format.size() <= stride)
            );
        }
    }

    #[test]
    fn packers_emit_whole_triangles_readable_through_the_pipeline_layout() {
        let extraction = test_extraction(3);
        let indices = entity_indices(&extraction);
        let scene = scene_vertices(&extraction, &indices);
        let gizmo = gizmo_vertices(&extraction, &indices);
        let entity_count = extraction.snapshot.entities.len();
        assert_eq!(entity_count, 3);
        assert_eq!(scene.len(), entity_count * 3);
        assert_eq!(vertex_range(&scene), 0..(entity_count as u32 * 3));
        assert_eq!(extraction.snapshot.gizmos.len(), 1);
        assert_eq!(gizmo.len(), 3);
        assert_eq!(vertex_range(&gizmo), 0..3);

        let stride = SceneVertex::STRIDE as usize;
        for vertices in [&scene, &gizmo] {
            let bytes = vertex_bytes(vertices);
            assert_eq!(bytes.len(), vertices.len() * stride);
            // Decode each vertex exactly as the GPU does: vertex index times
            // the pipeline stride plus the attribute offset.
            let read = |index: usize, attribute: &wgpu::VertexAttribute| -> Vec<f32> {
                let start = index * stride + attribute.offset as usize;
                bytes[start..start + attribute.format.size() as usize]
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .map(|chunk| f32::from_ne_bytes(*chunk))
                    .collect()
            };
            for (index, vertex) in vertices.iter().enumerate() {
                let [position, color, material] = &SceneVertex::ATTRIBUTES;
                assert_eq!(read(index, position), vertex.position);
                assert_eq!(read(index, color), vertex.color);
                assert_eq!(read(index, material), vertex.material);
            }
        }

        // Every scene triangle carries its own entity's material, in batch order.
        let batch_order = extraction
            .snapshot
            .batches
            .iter()
            .flat_map(|batch| batch.entity_ids.iter())
            .map(|id| &extraction.snapshot.entities[indices[id]])
            .collect::<Vec<_>>();
        for (triangle, entity) in scene.as_chunks::<3>().0.iter().zip(batch_order) {
            for vertex in triangle {
                assert_eq!(vertex.color, entity.material.base_color_factor);
                assert_eq!(
                    vertex.material,
                    [entity.material.metallic, entity.material.roughness]
                );
            }
        }
    }

    #[test]
    fn empty_scene_draws_no_partial_primitive() {
        let extraction = test_extraction(0);
        let indices = entity_indices(&extraction);
        let scene = scene_vertices(&extraction, &indices);
        let gizmo = gizmo_vertices(&extraction, &indices);
        assert!(scene.is_empty() && gizmo.is_empty());
        assert_eq!(vertex_range(&scene), 0..0);
        assert!(vertex_bytes(&scene).is_empty());
    }

    /// Vertex-stage input locations and formats declared by a WGSL shader,
    /// read with the same naga front end wgpu compiles it with.
    fn wgsl_vertex_inputs(source: &str) -> BTreeMap<u32, wgpu::VertexFormat> {
        use wgpu::naga::{Binding, ScalarKind, ShaderStage, TypeInner, VectorSize};
        let module = wgpu::naga::front::wgsl::parse_str(source).unwrap();
        let entry = module
            .entry_points
            .iter()
            .find(|entry| entry.stage == ShaderStage::Vertex)
            .unwrap();
        let mut inputs = BTreeMap::new();
        let mut record = |binding: &Option<Binding>, ty| {
            let Some(Binding::Location { location, .. }) = binding else {
                return;
            };
            let format = match module.types[ty].inner {
                TypeInner::Vector { size, scalar }
                    if scalar.kind == ScalarKind::Float && scalar.width == 4 =>
                {
                    match size {
                        VectorSize::Bi => wgpu::VertexFormat::Float32x2,
                        VectorSize::Tri => wgpu::VertexFormat::Float32x3,
                        VectorSize::Quad => wgpu::VertexFormat::Float32x4,
                    }
                }
                ref other => panic!("unexpected vertex input type {other:?}"),
            };
            inputs.insert(*location, format);
        };
        for argument in &entry.function.arguments {
            match &module.types[argument.ty].inner {
                TypeInner::Struct { members, .. } => {
                    for member in members {
                        record(&member.binding, member.ty);
                    }
                }
                _ => record(&argument.binding, argument.ty),
            }
        }
        inputs
    }

    #[test]
    fn shader_vertex_inputs_match_the_scene_vertex_layout() {
        let declared = |attributes: &[wgpu::VertexAttribute]| {
            attributes
                .iter()
                .map(|attribute| (attribute.shader_location, attribute.format))
                .collect::<BTreeMap<_, _>>()
        };
        assert_eq!(
            wgsl_vertex_inputs(PBR_SHADER),
            declared(&SceneVertex::ATTRIBUTES)
        );
        assert_eq!(
            wgsl_vertex_inputs(DEPTH_SHADER),
            declared(&SceneVertex::POSITION_ATTRIBUTES)
        );
    }
}
