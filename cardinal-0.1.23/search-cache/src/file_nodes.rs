use crate::{SlabIndex, SlabNode, ThinSlab};
use std::{
    ops::{Deref, DerefMut},
    path::{Path, PathBuf},
};

fn windows_drive_prefix_from_str(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        if bytes.len() == 2
            || matches!(bytes[2], b'/' | b'\\')
        {
            return Some(format!("{}/", &value[..2]));
        }
    }
    None
}

fn windows_drive_root_prefix(name: &str) -> Option<String> {
    windows_drive_prefix_from_str(name)
}

fn path_segments_below_root(path: &Path, root_prefix: &str) -> Option<Vec<String>> {
    if windows_drive_root_prefix(root_prefix).is_some() {
        #[cfg(windows)]
        {
            use std::path::{Component, Prefix};
            let want = root_prefix.as_bytes().first()?.to_ascii_lowercase();
            let mut comps = path.components();
            let Component::Prefix(prefix) = comps.next()? else {
                return None;
            };
            let letter = match prefix.kind() {
                Prefix::Disk(drive) | Prefix::VerbatimDisk(drive) => drive.to_ascii_lowercase(),
                _ => return None,
            };
            if letter != want {
                return None;
            }
            if !matches!(comps.next()?, Component::RootDir) {
                return None;
            }
            return Some(
                comps
                    .map(|component| component.as_os_str().to_string_lossy().into_owned())
                    .collect(),
            );
        }
        #[cfg(not(windows))]
        {
            let _ = path;
            return None;
        }
    }
    let stripped = path.strip_prefix("/").ok()?;
    Some(
        stripped
            .components()
            .map(|component| component.as_os_str().to_string_lossy().into_owned())
            .collect(),
    )
}

#[derive(Debug)]
pub struct FileNodes {
    path: PathBuf,
    ignore_paths: Vec<PathBuf>,
    slab: ThinSlab<SlabNode>,
    root: SlabIndex,
}

impl FileNodes {
    pub(crate) fn new(
        path: PathBuf,
        ignore_paths: Vec<PathBuf>,
        slab: ThinSlab<SlabNode>,
        root: SlabIndex,
    ) -> Self {
        Self {
            path,
            ignore_paths,
            slab,
            root,
        }
    }

    pub(crate) fn root(&self) -> SlabIndex {
        self.root
    }

    pub fn node_path(&self, index: SlabIndex) -> Option<PathBuf> {
        let mut current = index;
        let mut segments = vec![];
        while let Some(parent) = self.slab.get(current)?.parent() {
            segments.push(self.slab.get(current)?.name());
            current = parent;
        }
        let prefix = self.root_prefix();
        if segments.is_empty() {
            return Some(PathBuf::from(prefix));
        }
        segments.reverse();
        let mut joined = prefix;
        if !joined.ends_with('/') {
            joined.push('/');
        }
        joined.push_str(&segments.join("/"));
        Some(PathBuf::from(joined))
    }

    /// The slash-rooted path prefix of the slab tree. Unix keeps `/`; on Windows
    /// the tree root is the watched drive (for example `C:/`), so absolute path
    /// reconstruction and `in:` / filesystem-event lookups must preserve it.
    pub(crate) fn root_prefix(&self) -> String {
        if let Some(prefix) = windows_drive_prefix_from_str(&self.path.to_string_lossy()) {
            return prefix;
        }
        let root_name = self
            .slab
            .get(self.root)
            .map(|node| node.name())
            .unwrap_or("");
        windows_drive_root_prefix(root_name).unwrap_or_else(|| "/".to_string())
    }

    /// Components below the slab root for an absolute path, or `None` when the
    /// path is outside this tree (including a different Windows drive).
    pub(crate) fn segments_below_root(&self, path: &Path) -> Option<Vec<String>> {
        path_segments_below_root(path, &self.root_prefix())
    }

    pub(crate) fn path(&self) -> &Path {
        &self.path
    }

    pub(crate) fn ignore_paths(&self) -> &Vec<PathBuf> {
        &self.ignore_paths
    }

    pub(crate) fn take_slab(&mut self) -> ThinSlab<SlabNode> {
        std::mem::take(&mut self.slab)
    }

    pub(crate) fn put_slab(&mut self, slab: ThinSlab<SlabNode>) {
        self.slab = slab;
    }

    pub(crate) fn into_parts(self) -> (PathBuf, Vec<PathBuf>, SlabIndex, ThinSlab<SlabNode>) {
        let Self {
            path,
            ignore_paths,
            slab,
            root,
        } = self;
        (path, ignore_paths, root, slab)
    }
}

impl Deref for FileNodes {
    type Target = ThinSlab<SlabNode>;

    fn deref(&self) -> &Self::Target {
        &self.slab
    }
}

impl DerefMut for FileNodes {
    fn deref_mut(&mut self) -> &mut Self::Target {
        &mut self.slab
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_drive_prefix_is_recognized() {
        assert_eq!(windows_drive_root_prefix("C:"), Some("C:/".to_string()));
        assert_eq!(windows_drive_root_prefix("C:\\"), Some("C:/".to_string()));
        assert_eq!(windows_drive_root_prefix("c:/"), Some("c:/".to_string()));
        assert_eq!(windows_drive_root_prefix("/"), None);
        assert_eq!(windows_drive_root_prefix("C"), None);
        assert_eq!(windows_drive_prefix_from_str("D:/Users/me"), Some("D:/".to_string()));
        assert_eq!(windows_drive_prefix_from_str("/Users/me"), None);
    }
}
