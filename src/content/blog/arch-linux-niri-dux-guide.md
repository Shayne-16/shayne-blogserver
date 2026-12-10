---
title: "Arch Linux 从零安装与 Niri + Dux 桌面环境配置"
description: "记录 Arch Linux 基础系统安装、GRUB 引导、网络与开发环境配置，以及通过官方交互式安装器部署 Niri 和 Dux Modular Shell 的完整过程。"
pubDate: "2026-12-10"
published: false
featured: true
tags: ["系统折腾","archlinux"]
series: "折腾linux系列"
---

# Arch Linux 从零安装与 Niri + Dux 桌面环境配置

> 本文是一份面向实际操作的中文安装记录，重点介绍 Arch Linux 基础系统、GRUB、Niri 和 Dux Modular Shell。
>
> **说明：** 这份教程根据已确认的安装路线整理：Arch Linux、GRUB、Niri，以及通过 Dux 官方交互式安装器安装 Dux。由于原始安装过程中的磁盘容量、分区布局、显卡型号、具体软件清单等信息并未全部留存，本文采用一套通用的 UEFI + GPT + ext4 示例方案。示例参数不代表任何人的真实设备信息。执行前必须根据自己的机器调整，不能直接照抄磁盘设备名。

## 目录

- [1. 安装路线与准备工作](#1-安装路线与准备工作)
- [2. 制作安装介质并启动](#2-制作安装介质并启动)
- [3. 检查启动模式与网络](#3-检查启动模式与网络)
- [4. 磁盘分区与文件系统](#4-磁盘分区与文件系统)
- [5. 安装基础系统](#5-安装基础系统)
- [6. 配置新系统](#6-配置新系统)
- [7. 安装 GRUB](#7-安装-grub)
- [8. 首次启动与基础验证](#8-首次启动与基础验证)
- [9. 安装 Niri 与 Dux Modular Shell](#9-安装-niri-与-dux-modular-shell)
- [10. 理解 Niri 与 Dux 的关系](#10-理解-niri-与-dux-的关系)
- [11. Dux 的日常配置与使用](#11-dux-的日常配置与使用)
- [12. 开发环境配置建议](#12-开发环境配置建议)
- [13. 更新、维护与恢复](#13-更新维护与恢复)
- [14. 常见问题排查](#14-常见问题排查)
- [15. 安装完成检查表](#15-安装完成检查表)
- [参考资料](#参考资料)

---

## 1. 安装路线与准备工作

### 1.1 最终系统组成

本文的桌面环境不是 KDE Plasma 或 GNOME，而是由以下部分组成：

| 组件 | 职责 |
|---|---|
| Arch Linux | 基础发行版，提供内核、驱动、系统服务和软件包管理 |
| systemd | 初始化系统与服务管理 |
| GRUB | 系统引导程序 |
| Wayland | 图形显示协议 |
| Niri | Wayland 合成器及滚动式平铺窗口管理器 |
| Dux Modular Shell（DMS） | 桌面 Shell，提供面板、启动器、通知、控制中心等交互界面 |
| Dux 安装器 | 交互式部署程序，负责安装依赖并配置所选组件 |

这里需要区分两个概念：

- **Niri 负责窗口与显示会话。** 它管理窗口布局、工作区、输入输出和 Wayland 会话。
- **Dux 负责桌面交互界面。** 它提供面板、应用启动器、通知、设置界面等 Shell 功能。

Dux 不是 Niri 的替代品。两者配合后，才构成本文所说的桌面体验。

### 1.2 安装前准备

准备：

1. 一台支持 x86_64 的电脑。
2. 一个容量足够的 USB 闪存盘。
3. 稳定的网络连接。
4. Arch Linux 官方 ISO。
5. 重要数据的独立备份。

**特别注意：** 安装过程中的分区和格式化会造成数据丢失。确认备份完成后再操作。

### 1.3 下载 Arch Linux

从 Arch Linux 官方下载页面获取 ISO：

<https://archlinux.org/download/>

建议优先使用官方镜像站。下载后可以根据官方说明校验 ISO 的 SHA-256 或签名，避免镜像损坏或文件被篡改。

Linux 下校验 SHA-256：

```bash
sha256sum archlinux-*.iso
```

将输出与下载页面公布的校验值比较。两者必须完全一致。

---

## 2. 制作安装介质并启动

可以使用 Rufus、balenaEtcher 或 Linux 下的 `dd` 制作启动盘。

Linux 下使用 `dd` 时，先确认 USB 设备名：

```bash
lsblk -o NAME,SIZE,MODEL,TRAN
```

假设 USB 设备是 `/dev/sdX`，写入命令如下：

```bash
sudo dd if=archlinux.iso of=/dev/sdX bs=4M status=progress oflag=sync
```

**危险提示：** `/dev/sdX` 只是占位符。必须替换成整个 USB 设备，而不是它的某个分区。选错设备会覆盖其他磁盘数据。

写入完成后执行：

```bash
sync
```

重启电脑，在固件启动菜单中选择 USB 启动项。优先使用带有 `UEFI` 标识的启动项。

---

## 3. 检查启动模式与网络

### 3.1 确认 UEFI 模式

进入 Arch 安装环境后执行：

```bash
ls /sys/firmware/efi/efivars
```

如果目录存在且能够列出内容，说明当前以 UEFI 模式启动。

如果目录不存在，不要继续按照本文的 UEFI + GPT + GRUB 步骤操作。应先重新进入固件启动菜单，选择 UEFI 启动项。

### 3.2 检查网络

查看网络设备：

```bash
ip link
```

检查网络连通性：

```bash
ping -c 4 archlinux.org
```

有线网络通常可以通过安装环境中的网络服务自动连接。Wi-Fi 可以使用 `iwctl`：

```bash
iwctl
```

进入交互界面后，先查看无线设备：

```text
device list
```

扫描网络：

```text
station wlan0 scan
```

列出可用网络：

```text
station wlan0 get-networks
```

连接 Wi-Fi：

```text
station wlan0 connect "WiFi名称"
```

根据提示输入密码，完成后退出：

```text
exit
```

注意：`wlan0` 只是示例名称。实际设备名以 `device list` 的输出为准。

### 3.3 校准系统时间

```bash
timedatectl status
```

Arch 安装环境通常会通过网络时间服务同步时间。若时间明显不正确，先检查网络连接，再检查时间同步状态。

---

## 4. 磁盘分区与文件系统

本文采用一个便于理解的示例布局：

| 分区 | 建议用途 | 文件系统 | 挂载点 |
|---|---|---|---|
| EFI System Partition | UEFI 引导文件 | FAT32 | `/efi` |
| Linux 根分区 | 系统、软件和用户目录 | ext4 | `/` |

这只是一个简单示例。独立 `/home`、Swap、Btrfs 子卷、加密分区等都属于可选设计，不应在不了解数据布局的情况下临时添加。

### 4.1 识别目标磁盘

```bash
lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINTS,MODEL
```

仔细确认目标磁盘。下面以 `/dev/nvme0n1` 为例；SATA 磁盘可能是 `/dev/sda`，虚拟机中的设备名也可能不同。

### 4.2 使用 fdisk 创建 GPT 分区表

先进入分区工具：

```bash
fdisk /dev/nvme0n1
```

在 `fdisk` 交互界面中：

1. 输入 `g`，创建新的 GPT 分区表。
2. 输入 `n`，创建 EFI 分区。
3. 分区号使用默认值。
4. 起始扇区使用默认值。
5. 大小输入 `+1G`。
6. 再输入 `n`，创建根分区。
7. 分区号、起始扇区使用默认值。
8. 结束扇区使用默认值，让根分区使用剩余空间。
9. 输入 `t`，选择第一个分区；在类型列表中选择 `EFI System`（通常可输入 `1`，以当前 fdisk 提示为准）。
10. 输入 `p` 检查分区布局，确认第一个分区类型为 EFI System、第二个分区为 Linux filesystem。
11. 确认无误后输入 `w` 写入分区表。

如果磁盘上有需要保留的数据，不要执行创建新分区表的操作。应先制定适合现有布局的方案。

### 4.3 格式化分区

假设创建出的分区为：

- EFI：`/dev/nvme0n1p1`
- 根分区：`/dev/nvme0n1p2`

格式化 EFI 分区：

```bash
mkfs.fat -F 32 /dev/nvme0n1p1
```

格式化根分区：

```bash
mkfs.ext4 /dev/nvme0n1p2
```

格式化会清除对应分区原有数据。执行前再次核对设备名。

### 4.4 挂载分区

```bash
mount /dev/nvme0n1p2 /mnt
mkdir -p /mnt/efi
mount /dev/nvme0n1p1 /mnt/efi
```

检查：

```bash
lsblk -f
```

确认根分区挂载到 `/mnt`，EFI 分区挂载到 `/mnt/efi`。

---

## 5. 安装基础系统

### 5.1 更新镜像数据库

```bash
pacman -Sy
```

安装时应避免在已经安装好的系统中长期单独执行 `pacman -Sy` 后不升级系统。Arch 是滚动更新发行版，日常维护应使用完整系统升级。

### 5.2 安装基础软件包

```bash
pacstrap -K /mnt \
  base \
  linux \
  linux-firmware \
  networkmanager \
  sudo \
  vim \
  nano \
  man-db \
  man-pages \
  texinfo \
  grub \
  efibootmgr \
  dosfstools \
  e2fsprogs
```

说明：

- `base`：基础系统工具。
- `linux`：Arch 默认 Linux 内核包。
- `linux-firmware`：常见硬件固件。
- CPU 微码：根据处理器单独选择 `amd-ucode` 或 `intel-ucode`，不要同时安装两者。AMD 处理器执行 `pacman -S amd-ucode`；Intel 处理器执行 `pacman -S intel-ucode`。
- `networkmanager`：网络管理服务。
- `sudo`：普通用户执行管理命令。
- `grub`、`efibootmgr`：后续配置 UEFI GRUB。
- `dosfstools`、`e2fsprogs`：维护本文使用的文件系统。

先查看处理器信息：

```bash
lscpu
```

然后按 CPU 厂商安装对应微码。例如 AMD：

```bash
pacman -S amd-ucode
```

Intel 则执行：

```bash
pacman -S intel-ucode
```

### 5.3 生成 fstab

```bash
genfstab -U /mnt >> /mnt/etc/fstab
```

检查生成结果：

```bash
cat /mnt/etc/fstab
```

`fstab` 用于描述系统启动时需要挂载的文件系统。使用 UUID 比直接写入设备名更可靠。

### 5.4 进入新系统

```bash
arch-chroot /mnt
```

从现在开始，命令是在刚刚安装到磁盘的新系统中执行，而不是安装 U 盘的临时环境。

---

## 6. 配置新系统

### 6.1 设置时区

例如，使用中国标准时间：

```bash
ln -sf /usr/share/zoneinfo/Asia/Shanghai /etc/localtime
hwclock --systohc
```

如果使用其他时区，将 `Asia/Shanghai` 替换为对应的时区数据库路径。

### 6.2 配置语言环境

编辑：

```bash
vim /etc/locale.gen
```

找到并取消以下行的注释：

```text
en_US.UTF-8 UTF-8
zh_CN.UTF-8 UTF-8
```

生成 locale：

```bash
locale-gen
```

设置系统默认语言：

```bash
echo 'LANG=en_US.UTF-8' > /etc/locale.conf
```

将系统界面默认语言设为英文，可以减少部分命令行程序的编码和日志检索问题。中文输入法和中文显示可以在图形环境中单独配置。

### 6.3 设置主机名

```bash
echo "arch-workstation" > /etc/hostname
```

这里的名称是示例，请换成自己希望使用的非敏感主机名。

配置 hosts：

```bash
vim /etc/hosts
```

写入：

```text
127.0.0.1   localhost
::1         localhost
127.0.1.1   arch-workstation.localdomain arch-workstation
```

确保最后一行的主机名与 `/etc/hostname` 一致。

### 6.4 设置 root 密码

```bash
passwd
```

按提示设置密码。不要把密码写入教程、截图或公开仓库。

### 6.5 创建普通用户

```bash
useradd -m -G wheel -s /bin/bash devuser
passwd devuser
```

`devuser` 是示例账户名，发布教程时不要替换成自己的真实用户名。

### 6.6 配置 sudo

执行：

```bash
EDITOR=vim visudo
```

找到：

```text
# %wheel ALL=(ALL:ALL) ALL
```

取消注释：

```text
%wheel ALL=(ALL:ALL) ALL
```

保存并退出。`visudo` 会在保存时检查语法，比直接编辑 sudoers 文件更安全。

### 6.7 启用网络服务

```bash
systemctl enable NetworkManager
```

---

## 7. 安装 GRUB

本文使用 UEFI + GPT，因此安装 UEFI 版本的 GRUB。

### 7.1 确认 EFI 分区挂载

```bash
findmnt /efi
```

应当显示 EFI 分区挂载在 `/efi`。如果没有挂载，先检查 `/etc/fstab` 和安装时的挂载操作。

### 7.2 安装 GRUB 到 EFI 分区

```bash
grub-install \
  --target=x86_64-efi \
  --efi-directory=/efi \
  --bootloader-id=GRUB
```

### 7.3 生成 GRUB 配置

```bash
grub-mkconfig -o /boot/grub/grub.cfg
```

检查是否成功生成配置文件：

```bash
ls -l /boot/grub/grub.cfg
```

### 7.4 关于 Secure Boot

本文不配置 Secure Boot。不同固件、密钥管理和引导链的配置方式有所不同。如果设备启用了 Secure Boot，不能简单地假设未签名的 GRUB 一定可以启动。

需要启用 Secure Boot 时，应单独规划签名链和密钥管理，并按照 ArchWiki 的对应文档操作。

---

## 8. 首次启动与基础验证

退出 chroot：

```bash
exit
```

卸载安装目标：

```bash
umount -R /mnt
```

重启：

```bash
reboot
```

在重启前移除安装 U 盘，避免再次进入安装环境。

进入新系统后，使用普通用户登录并检查：

```bash
uname -r
```

检查磁盘挂载：

```bash
lsblk -f
findmnt
```

检查网络：

```bash
systemctl status NetworkManager
ip addr
ping -c 4 archlinux.org
```

检查 GRUB 是否正常：

```bash
sudo efibootmgr -v
```

如果能进入系统、网络正常、根分区和 EFI 分区挂载正确，说明基础系统安装阶段基本完成。

---

## 9. 安装 Niri 与 Dux Modular Shell

这一部分是整套桌面环境的重点。

### 9.1 先理解 Dux 安装器做什么

Dux 官方提供交互式安装器。它不只是安装一个面板程序，而是根据发行版安装依赖，并让用户选择合成器、终端等组件，然后部署相应的桌面配置。

官方快速安装命令：

```bash
curl -fsSL https://install.duxlabs.dev | sh
```

该安装器支持 Arch Linux 及其衍生发行版。安装过程中会识别发行版并使用对应的软件包管理方式。

**安全建议：** `curl ... | sh` 会将网络下载的脚本直接交给 Shell 执行。正式执行前，可以先下载并阅读脚本：

```bash
curl -fsSLo /tmp/dux-install.sh https://install.duxlabs.dev
less /tmp/dux-install.sh
```

确认来源和内容后再运行：

```bash
sh /tmp/dux-install.sh
```

如果官方文档更新了安装方式，应以当前官方说明为准。

### 9.2 运行交互式安装器

执行：

```bash
curl -fsSL https://install.duxlabs.dev | sh
```

安装器会启动交互式界面。具体选项可能随着版本更新而变化，下面说明选择原则，而不是假设每个版本的菜单文字完全相同。

建议按以下方向选择：

1. **发行版：** 确认识别为 Arch Linux。
2. **Compositor（合成器）：** 选择 `niri`。
3. **Terminal（终端）：** 选择自己希望使用的终端。Dux 文档列出的选项包括 Ghostty、Kitty 和 Alacritty；如果没有特别偏好，可以使用安装器推荐的默认选项。
4. **Dux Modular Shell：** 安装。
5. **可选组件：** 根据实际需求决定，不需要为了完成基础桌面而盲目安装所有扩展。
6. **配置部署：** 允许安装器为所选合成器部署初始配置。

安装器会根据 Arch 软件包生态安装相应依赖。不要在安装器运行过程中同时执行其他 pacman 操作，以免锁文件冲突。

### 9.3 安装结束后检查软件包

```bash
pacman -Q niri
```

检查 Dux 命令：

```bash
command -v dms
dms --help
```

检查 Niri：

```bash
niri --version
```

如果命令不存在，先查看安装器输出和软件包安装日志，不要立即重复执行安装脚本。

### 9.4 退出并进入 Niri 会话

如果当前系统还没有图形登录管理器，最直接的验证方式是在 TTY 登录后尝试启动 Niri：

```bash
niri
```

如果需要由 D-Bus 会话启动，可根据当前会话环境使用：

```bash
dbus-run-session niri
```

不要在已经存在的 Wayland 桌面会话中再次嵌套启动普通 Niri 会话。实际启动方式应以安装器部署的会话入口和当前系统服务为准。

如果安装器配置了图形登录管理器，则在登录界面选择 Niri 会话，再登录即可。

### 9.5 验证 Dux 是否运行

进入 Niri 后，检查 DMS 进程和服务状态：

```bash
pgrep -a dms
```

查看 Dux 命令帮助：

```bash
dms --help
```

如果面板、启动器或通知没有出现，先检查 DMS 的日志和用户服务状态，再针对缺失组件排查。不同版本的服务名称可能变化，不建议直接照抄网上旧版本的 `systemctl --user` 服务名。

---

## 10. 理解 Niri 与 Dux 的关系

### 10.1 Wayland 是什么

Wayland 是一套图形显示协议及其生态。它定义客户端应用如何与合成器协作显示窗口、处理输入和共享图形缓冲区。

传统 X11 与 Wayland 的架构不同。使用 Niri 时，Niri 本身就是 Wayland 合成器，负责管理客户端窗口和显示输出。

### 10.2 Niri 是什么

Niri 是一个滚动式平铺 Wayland 合成器。它的窗口布局不是传统桌面中常见的固定网格，而是以列为主要组织方式，窗口可以沿水平方向延伸。

这种布局适合键盘驱动的工作流，也适合同时处理多个终端、编辑器和浏览器窗口。

### 10.3 Dux 是什么

Dux Modular Shell（DMS）是一套基于 Quickshell 技术构建的桌面 Shell。它负责桌面上层交互，例如：

- 面板与状态信息；
- 应用启动器；
- 通知；
- 快捷控制与系统状态；
- 壁纸和主题相关功能；
- 与合成器协作的桌面组件。

可以把它理解为：Niri 管理“窗口如何存在和排列”，Dux 管理“用户如何与桌面交互”。

### 10.4 为什么安装顺序要合理

先确保基础系统、网络、用户权限和引导程序正常，再安装 Niri 与 Dux。这样出现问题时，可以判断问题来自基础系统、图形驱动、Wayland 合成器，还是 Dux Shell，而不是把所有故障混在一起排查。

---

## 11. Dux 的日常配置与使用

### 11.1 配置文件位置

Dux 和 Niri 的用户配置通常位于用户主目录下的配置目录中，例如：

```text
~/.config/
```

不要直接删除整个 `~/.config`。其中可能保存终端、编辑器和其他应用的个人配置。

先检查实际生成的文件：

```bash
find ~/.config -maxdepth 3 -type f | sort | less
```

Niri 的配置通常位于：

```text
~/.config/niri/
```

具体文件名和 Dux 的目录结构可能随版本变化，应以安装器实际生成的内容为准。

### 11.2 Niri 配置使用 KDL

Niri 使用 KDL 作为配置语言。KDL 是一种面向配置场景的结构化文本格式。

示意：

```kdl
// 这是 KDL 语法示意，不是完整可直接替换的 Niri 配置
layout {
    gaps 8
}
```

修改配置前先备份：

```bash
cp -a ~/.config/niri ~/.config/niri.backup
```

修改后，应使用当前版本 Niri 提供的配置检查或重载方式验证。不要把其他版本的配置片段直接复制进来。

### 11.3 Dux 配置与命令行工具

Dux 提供 `dms` 命令行工具。先查看本机版本支持的命令：

```bash
dms --help
```

部分版本提供配置初始化命令，例如：

```bash
dms setup
```

官方文档也介绍了按类别部署配置的方式，例如：

```bash
dms setup binds
dms setup colors
```

这些命令适用于相应版本和安装方式；如果使用官方交互式安装器已经部署了配置，不要为了“再初始化一次”而盲目覆盖现有文件。

### 11.4 主题、壁纸和颜色

Dux 的主题与壁纸功能可能涉及自动颜色生成。更换壁纸后，相关工具可以根据图像生成配色方案。具体入口以当前 Dux 版本的设置界面为准。

建议先熟悉默认设置，再逐步调整：

1. 壁纸；
2. 主题与强调色；
3. 面板位置和尺寸；
4. 字体与界面密度；
5. 快捷键；
6. 通知和媒体控制。

每次只修改一类设置，出现异常时更容易定位原因。

---

## 12. 开发环境配置建议

Arch Linux 的优势之一是软件包更新较快，适合构建现代开发环境。以下是可按需安装的工具，不代表它们都属于 Dux 的依赖。

### 12.1 基础开发工具

```bash
sudo pacman -S --needed \
  base-devel \
  git \
  cmake \
  ninja \
  pkgconf \
  gdb \
  clang \
  lldb
```

用途：

- `base-devel`：常用构建工具集合。
- `git`：版本控制。
- `cmake`、`ninja`：构建系统。
- `pkgconf`：查找系统库和编译参数。
- `gdb`、`lldb`：调试器。
- `clang`：LLVM C/C++ 工具链。

### 12.2 C / C++

```bash
sudo pacman -S --needed gcc
```

检查：

```bash
gcc --version
g++ --version
clang --version
```

### 12.3 Zig

Zig 的版本与 Arch 仓库、AUR 或官方发布渠道有关。建议从 Zig 官方下载页确认当前稳定版：

<https://ziglang.org/download/>

安装后检查：

```bash
zig version
```

不要将某个旧版本的安装命令写成永久有效的教程步骤。

### 12.4 Rust

可以通过官方 rustup 安装 Rust 工具链：

<https://rustup.rs/>

检查：

```bash
rustc --version
cargo --version
```

### 12.5 常用工具

```bash
sudo pacman -S --needed \
  curl \
  wget \
  unzip \
  zip \
  jq \
  tree \
  ripgrep \
  fd \
  fzf \
  htop \
  fastfetch
```

根据实际工作流再安装编辑器、IDE、数据库、容器工具和图形开发库。

---

## 13. 更新、维护与恢复

### 13.1 完整更新系统

```bash
sudo pacman -Syu
```

Arch Linux 是滚动更新发行版。不要长期只更新单个软件包而忽略系统整体依赖关系。

### 13.2 清理缓存

可以使用：

```bash
sudo paccache -r
```

如果系统没有 `paccache`，安装 `pacman-contrib`：

```bash
sudo pacman -S pacman-contrib
```

不要习惯性地删除所有包缓存。保留一定数量的旧包有助于出现问题时回退。

### 13.3 查看磁盘空间

```bash
df -h
```

查看块设备和挂载：

```bash
lsblk -f
```

### 13.4 维护配置备份

建议至少备份：

- `/etc` 中自己修改过的系统配置；
- `~/.config/niri/`；
- Dux 实际使用的配置目录；
- Shell 配置；
- 开发环境配置。

备份前检查是否含有令牌、密钥、私有地址或其他敏感信息。不要把未经清理的整个家目录上传到公开仓库。

---

## 14. 常见问题排查

### 14.1 安装器无法下载

检查 DNS 和网络：

```bash
ping -c 4 archlinux.org
curl -I https://install.duxlabs.dev
```

如果网络无法访问域名，先解决网络问题。不要从来源不明的网站下载替代脚本。

### 14.2 pacman 提示数据库锁定

先确认是否有另一个 pacman 或包管理进程正在运行：

```bash
ps aux | grep -E 'pacman|yay|paru'
```

如果确实有正在工作的包管理进程，应等待其完成。不要直接删除锁文件来绕过锁机制。

### 14.3 Niri 启动后黑屏或退出

回到 TTY，检查：

```bash
journalctl -b -p warning
```

重点排查：

- 显卡驱动与内核；
- 当前会话是否已经是 Wayland；
- D-Bus 会话；
- Niri 配置语法；
- 显示输出和多屏配置。

### 14.4 Dux 面板没有显示

先确认 Niri 本身能够正常运行，再检查 DMS 是否启动：

```bash
pgrep -a dms
```

查看当前用户会话日志：

```bash
journalctl --user -b
```

Dux 组件名称和服务组织方式可能随版本改变。先依据当前版本官方文档确认服务名，不要直接套用旧教程中的服务名称。

### 14.5 更新后桌面异常

先记录更新了哪些软件包：

```bash
grep -E '\[ALPM\] (upgraded|installed|removed)' /var/log/pacman.log | tail -n 80
```

如果怀疑是配置问题，先备份配置，再临时移开最近修改的文件。不要直接删除整个配置目录。

---

## 15. 安装完成检查表

- [ ] 能够从 UEFI 固件启动 GRUB。
- [ ] 能够进入 Arch Linux。
- [ ] 普通用户可以登录。
- [ ] `sudo` 权限正常。
- [ ] NetworkManager 正常工作。
- [ ] 系统时间和 locale 正确。
- [ ] 根分区和 EFI 分区挂载正确。
- [ ] Niri 能够启动。
- [ ] Dux Modular Shell 能够启动。
- [ ] 面板、启动器、通知等核心功能正常。
- [ ] 终端可以正常打开。
- [ ] C/C++ 等开发工具链可以正常使用。
- [ ] 已备份关键配置。

---

## 参考资料

以下资料以官方文档为准。软件包名称、安装器选项和配置命令可能随版本更新。

1. Arch Linux Installation Guide：<https://wiki.archlinux.org/title/Installation_guide>
2. Arch Linux GRUB：<https://wiki.archlinux.org/title/GRUB>
3. Arch Linux NetworkManager：<https://wiki.archlinux.org/title/NetworkManager>
4. Niri 官方文档：<https://github.com/YaLTeR/niri>
5. Dux 官方文档：<https://duxlabs.dev/docs/>
6. Dux 快速开始：<https://duxlabs.dev/docs/getting-started>
7. Dux 交互式安装器：<https://duxlabs.dev/docs/duxinstall>
8. Dux Arch 安装说明：<https://duxlabs.dev/docs/dms/installation>

---

## 结语

Arch Linux 的安装并不只是把系统写入磁盘。理解分区、文件系统、引导程序、服务管理和图形会话之间的关系，才能在系统出现问题时独立定位原因。

Niri 与 Dux 的组合也体现了 Linux 桌面的一种模块化思路：合成器负责窗口与显示会话，桌面 Shell 负责交互界面，两者可以分别理解、配置和维护。

本文会随着实际使用经验和官方软件版本更新继续修订。
